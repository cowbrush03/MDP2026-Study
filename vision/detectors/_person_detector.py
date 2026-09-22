"""Small YOLOv8 ONNX wrapper that detects only people for seat occupancy."""

from __future__ import annotations

import logging
import os
from typing import Any, Dict, List

import cv2
import numpy as np

logger = logging.getLogger("vision.person_detector")


class PersonDetector:
    def __init__(self, confidence: float = 0.5, iou: float = 0.45) -> None:
        self.confidence = confidence
        self.iou = iou
        self.input_size = (640, 640)
        self.session = None
        self.net = None
        model = os.path.join(os.path.dirname(__file__), "..", "yolov8n.onnx")
        if not os.path.exists(model):
            raise FileNotFoundError(f"사람 감지 모델이 없습니다: {model}")
        try:
            import onnxruntime as ort
            options = ort.SessionOptions()
            options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            self.session = ort.InferenceSession(
                os.path.abspath(model), options, providers=["CPUExecutionProvider"]
            )
            self.input_name = self.session.get_inputs()[0].name
            self.output_name = self.session.get_outputs()[0].name
        except Exception as exc:
            logger.warning("ONNX Runtime 사용 불가, OpenCV DNN으로 전환: %s", exc)
            self.net = cv2.dnn.readNetFromONNX(os.path.abspath(model))

    def detect(self, image: np.ndarray) -> List[Dict[str, Any]]:
        height, width = image.shape[:2]
        canvas, scale, pad_x, pad_y = self._letterbox(image)
        blob = cv2.dnn.blobFromImage(canvas, 1 / 255.0, self.input_size,
                                     swapRB=True, crop=False)
        if self.session is not None:
            output = self.session.run([self.output_name], {self.input_name: blob})[0]
        else:
            self.net.setInput(blob)
            output = self.net.forward()
        predictions = np.squeeze(output).T
        boxes = predictions[:, :4]
        scores = predictions[:, 4:]
        class_ids = np.argmax(scores, axis=1)
        confidences = scores[np.arange(len(scores)), class_ids]
        mask = (class_ids == 0) & (confidences >= self.confidence)
        boxes, confidences = boxes[mask], confidences[mask]
        if len(boxes) == 0:
            return []

        xyxy = np.empty_like(boxes)
        xyxy[:, 0] = (boxes[:, 0] - boxes[:, 2] / 2 - pad_x) / scale
        xyxy[:, 1] = (boxes[:, 1] - boxes[:, 3] / 2 - pad_y) / scale
        xyxy[:, 2] = (boxes[:, 0] + boxes[:, 2] / 2 - pad_x) / scale
        xyxy[:, 3] = (boxes[:, 1] + boxes[:, 3] / 2 - pad_y) / scale
        nms_boxes = [[int(x1), int(y1), int(x2 - x1), int(y2 - y1)]
                     for x1, y1, x2, y2 in xyxy]
        indexes = cv2.dnn.NMSBoxes(nms_boxes, confidences.tolist(),
                                   self.confidence, self.iou)
        results = []
        for index in np.array(indexes).flatten() if len(indexes) else []:
            x1, y1, x2, y2 = xyxy[index]
            results.append({
                "box": [max(0, int(x1)), max(0, int(y1)),
                        min(width, int(x2)), min(height, int(y2))],
                "confidence": float(confidences[index]),
            })
        return results

    def _letterbox(self, image: np.ndarray):
        height, width = image.shape[:2]
        scale = min(self.input_size[0] / width, self.input_size[1] / height)
        new_width, new_height = int(width * scale), int(height * scale)
        resized = cv2.resize(image, (new_width, new_height), interpolation=cv2.INTER_LINEAR)
        canvas = np.full((self.input_size[1], self.input_size[0], 3), 114, dtype=np.uint8)
        pad_x = (self.input_size[0] - new_width) // 2
        pad_y = (self.input_size[1] - new_height) // 2
        canvas[pad_y:pad_y + new_height, pad_x:pad_x + new_width] = resized
        return canvas, scale, pad_x, pad_y
