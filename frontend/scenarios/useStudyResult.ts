"use client";

import { useCallback, useRef, useState } from "react";
import QRCode from "qrcode";
import { apiFetch } from "../lib/api";
import { createResultRequestId, studyResultUrl } from "../lib/studyResults";
import type { StudyResultPayload, StudyResultReference } from "../lib/studyResults";

export function useStudyResult() {
  const pending = useRef<{ creation_id: string; result: StudyResultPayload } | null>(null);
  const generation = useRef(0);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);

  const upload = useCallback(async () => {
    if (!pending.current) return;
    const version = ++generation.current;
    const body = pending.current;
    setSaving(true);
    setError(null);
    setQrUrl(null);
    try {
      const response = await apiFetch<StudyResultReference>("/api/v1/study-results", {
        method: "POST", body: JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok || !response.data) throw new Error(response.errorMessage ?? "결과 저장에 실패했습니다.");
      const url = studyResultUrl(process.env.NEXT_PUBLIC_RESULT_WEB_URL || window.location.origin, response.data.result_id);
      const image = await QRCode.toDataURL(url, { width: 320, margin: 2, errorCorrectionLevel: "M" });
      if (generation.current !== version) return;
      setQrUrl(image);
      setExpiresAt(response.data.expires_at);
    } catch (err) {
      if (generation.current === version)
        setError(err instanceof Error ? err.message : "결과 저장에 실패했습니다.");
    } finally {
      if (generation.current === version) setSaving(false);
    }
  }, []);

  const save = useCallback((result: StudyResultPayload) => {
    pending.current = { creation_id: createResultRequestId(), result };
    setExpiresAt(null);
    void upload();
  }, [upload]);

  const clear = useCallback(() => {
    generation.current++;
    pending.current = null;
    setQrUrl(null);
    setSaving(false);
    setError(null);
    setExpiresAt(null);
  }, []);

  return { qrUrl, saving, error, expiresAt, save, retry: upload, clear };
}
