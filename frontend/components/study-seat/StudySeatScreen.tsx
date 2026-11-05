"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import {
  ArrowRight, Check, Clock3, Lightbulb, Minus, Pause, Play, Plus,
  Power, ScanFace, Settings, Sparkles, Square, UserRound, X,
} from "lucide-react";
import { ConnectionBadge } from "../dashboard/ConnectionBadge";
import type { DetectionType, StudyState } from "../../scenarios/studySeatEngine";
import styles from "./StudySeatScreen.module.css";

interface Props {
  session: {
    studyState: StudyState; studySeconds: number; counting: boolean;
    canResume: boolean; resuming: boolean; status: string;
    lastDetection: DetectionType | "both" | null;
  };
  connected: boolean;
  currentTime: string;
  light: { on: boolean; brightness: number; toggle: () => void; change: (value: number) => void };
  controlError: string | null;
  calibrationError: string | null;
  postureCount: number;
  drowsinessCount: number;
  qrUrl: string;
  onStart: () => void;
  onResume: () => void;
  onFinish: () => void;
  onReset: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onTest: (types: DetectionType[]) => void;
}

function formatTime(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
}

export function StudySeatScreen(props: Props) {
  const { session, connected, currentTime, light, controlError, calibrationError } = props;
  const { studyState, studySeconds, counting, canResume, resuming, status, lastDetection } = session;
  const [showDeveloper, setShowDeveloper] = useState(false);
  const [developerMode, setDeveloperMode] = useState(false);
  const paused = studyState === "paused" || resuming;
  const calibrating = studyState === "calibrating" && !resuming;
  const title = studyState === "idle" ? "나를 위한 집중 공간"
    : paused ? "잠시 쉬어가는 중" : calibrating ? "학습 준비 중"
    : studyState === "finished" ? "오늘의 학습 기록" : "나의 학습 시간";

  return (
    <main className={`${styles.screen} ${studyState === "studying" && lastDetection ? styles.warning : ""}`}>
      <div className={styles.shell}>
        <header className={styles.header}>
          <div className={styles.brand}>
            <span className={styles.brandIcon}><Sparkles size={32} strokeWidth={1.6} aria-hidden="true" /></span>
            <div><p className={styles.eyebrow}>SMART SEAT</p><p className={styles.headerTitle}>{title}</p></div>
          </div>
          <div className={styles.headerStatus}>
            <ConnectionBadge connected={connected} />
            <span className={styles.clock}><Clock3 size={23} aria-hidden="true" /><time suppressHydrationWarning>{currentTime || "--:--:--"}</time></span>
          </div>
        </header>

        <div className={styles.body}>
          {studyState === "idle" && (
            <section className={styles.welcome} aria-labelledby="welcome-title">
              <div className={styles.welcomeMain}>
                <span className={styles.sectionLabel}>오롯이, 나의 학습에 집중할 시간</span>
                <h1 id="welcome-title" className={styles.welcomeTitle}>편안하게 앉고,<br />집중을 시작하세요.</h1>
                <p className={styles.description}>자세와 졸음을 살피고, 나의 학습 시간을 기록해요.</p>
                <button className={styles.primaryButton} onClick={props.onStart} disabled={!connected}>
                  <Play size={30} fill="currentColor" aria-hidden="true" />학습 시작<ArrowRight size={28} aria-hidden="true" />
                </button>
                <p className={styles.helper}>{connected ? "시작하면 먼저 나에게 맞는 기준 자세를 확인해요." : "시스템이 연결되면 학습을 시작할 수 있어요."}</p>
              </div>
              <ol className={styles.steps} aria-label="학습 시작 안내">
                <li><span>01</span><div><UserRound size={32} aria-hidden="true" /><h2>의자에 편안하게 앉기</h2><p>등을 기대고 평소 학습 자세를 잡아주세요.</p></div></li>
                <li><span>02</span><div><ScanFace size={32} aria-hidden="true" /><h2>정면의 카메라 바라보기</h2><p>화면 위 카메라에 얼굴이 보이도록 해주세요.</p></div></li>
                <li><span>03</span><div><Play size={30} aria-hidden="true" /><h2>준비되면 학습 시작</h2><p>자세 확인이 끝나면 기록을 시작해요.</p></div></li>
              </ol>
            </section>
          )}

          {(calibrating || paused) && (
            <section className={styles.intermission} aria-labelledby="session-title">
              <div className={styles.stateIcon}>{calibrating || resuming ? <ScanFace size={50} aria-hidden="true" /> : <Pause size={46} aria-hidden="true" />}</div>
              <span className={styles.sectionLabel}>{calibrating || resuming ? "나에게 맞는 기준 자세 확인" : "기록은 그대로, 잠시 일시정지"}</span>
              <h1 id="session-title">{calibrating || resuming ? "정면을 바라봐 주세요." : canResume ? "다시 오셨네요." : "잠시 자리를 비우셨나요?"}</h1>
              <p className={styles.description}>{calibrating || resuming ? "편안한 자세를 유지하면 확인 후 학습을 시작해요." : canResume ? "준비되면 아래 버튼으로 학습을 이어가세요." : "자리에 앉아 카메라에 얼굴이 보이도록 해주세요."}</p>
              {paused && <p className={styles.pausedTime} aria-label={`기록된 학습 시간 ${formatTime(studySeconds)}`}>{formatTime(studySeconds)}</p>}
              <p className={styles.sessionStatus} role="status"><span className={styles.statusDot} />{status}</p>
              {paused && <button className={styles.primaryButton} onClick={props.onResume} disabled={!canResume}>
                <Play size={28} fill="currentColor" aria-hidden="true" />{resuming ? "자세 확인 중" : "학습 재개"}<ArrowRight size={28} aria-hidden="true" />
              </button>}
              {paused && <p className={styles.helper}>학습을 재개하면 이전 조명 설정으로 돌아가요.</p>}
              {(calibrationError || controlError) && <p className={styles.error} role="alert">{calibrationError || controlError}</p>}
              <div className={styles.inlineActions}>
                {(calibrating || resuming) && <button className={styles.secondaryButton} onClick={props.onRetry}>자세 확인 다시 요청</button>}
                <button className={styles.secondaryButton} onClick={calibrating ? props.onCancel : props.onFinish}>{calibrating ? "시작 취소" : "학습 종료"}</button>
              </div>
            </section>
          )}

          {studyState === "studying" && (
            <section className={styles.workspace} aria-label="학습 화면">
              <div className={styles.timerArea}>
                <p className={styles.sectionLabel}><span className={counting ? styles.liveDot : styles.statusDot} />{counting ? "지금까지 집중한 시간" : "학습 시간 일시정지"}</p>
                <h1 className={styles.timer} aria-label={`학습 시간 ${formatTime(studySeconds)}`}>{formatTime(studySeconds)}</h1>
                <p className={styles.sessionStatus} role="status">{status}</p>
                <div className={styles.feedbackArea} aria-live="polite">
                  {lastDetection && <p className={styles.feedback}>{lastDetection === "both" ? "자세와 졸음이 감지됐어요. 잠시 자세를 바로잡아 주세요."
                    : lastDetection === "posture" ? "자세가 흐트러졌어요. 편안하게 등을 펴주세요." : "졸음이 감지됐어요. 잠시 눈을 쉬어주세요."}</p>}
                  {controlError && <p className={styles.error} role="alert">{controlError}</p>}
                </div>
              </div>
              <LightControls {...light} />
            </section>
          )}

          {studyState === "finished" && (
            <section className={styles.results} aria-labelledby="result-title">
              <div className={styles.resultSummary}>
                <span className={styles.sectionLabel}><Check size={25} aria-hidden="true" />오늘도 한 걸음 더</span>
                <h1 id="result-title">수고하셨어요.</h1>
                <p className={styles.description}>오늘 쌓은 집중의 시간을 확인해보세요.</p>
                <p className={styles.resultTime}>{formatTime(studySeconds)}</p>
                <div className={styles.stats}>
                  <div><p>자세 알림</p><strong>{props.postureCount}<small>회</small></strong></div>
                  <div><p>졸음 알림</p><strong>{props.drowsinessCount}<small>회</small></strong></div>
                </div>
              </div>
              <div className={styles.qrArea}>
                <div className={styles.qrCode}><Image src={props.qrUrl} alt="학습 결과 QR 코드" width={320} height={320} unoptimized /></div>
                <h2>나의 학습 기록 가져가기</h2>
                <p>휴대폰으로 QR 코드를 스캔해 주세요.</p>
              </div>
            </section>
          )}
        </div>

        <footer className={styles.footer}>
          <button className={styles.settingsButton} onClick={() => setShowDeveloper(true)}><Settings size={23} aria-hidden="true" />개발자 모드</button>
          <span className={styles.footerNote}>{studyState === "studying" ? "편안한 자세로, 나의 속도에 맞춰 집중해요." : "AI 스마트 학습 좌석"}</span>
          {studyState === "studying" && <button className={styles.finishButton} onClick={props.onFinish}><Square size={21} aria-hidden="true" />학습 종료</button>}
          {studyState === "finished" && <button className={styles.finishButton} onClick={props.onReset}>처음으로<ArrowRight size={24} aria-hidden="true" /></button>}
        </footer>
      </div>
      {showDeveloper && <DeveloperModal enabled={developerMode} setEnabled={setDeveloperMode} onClose={() => setShowDeveloper(false)} onTest={props.onTest} studyState={studyState} />}
    </main>
  );
}

function LightControls({ on, brightness, toggle, change }: Props["light"]) {
  return (
    <section className={styles.lightPanel} aria-labelledby="lighting-title" data-on={on}>
      <div className={styles.lightHeading}>
        <span className={styles.lightIcon}><Lightbulb size={34} strokeWidth={1.6} aria-hidden="true" /></span>
        <div><h2 id="lighting-title">나의 학습 조명</h2><p>{on ? "눈이 편안한 밝기로 맞춰보세요." : "꺼져 있어요. 밝기는 다음에 켤 때 적용돼요."}</p></div>
        <button type="button" role="switch" aria-checked={on} aria-label="학습 조명 전원" onClick={toggle} className={styles.powerButton}>
          <Power size={24} aria-hidden="true" />{on ? "켜짐" : "꺼짐"}<span className={styles.switchTrack}><span /></span>
        </button>
      </div>
      <div className={styles.brightnessRow}>
        <button className={styles.stepButton} aria-label="조명 밝기 10% 낮추기" onClick={() => change(Math.max(0, brightness - 10))} disabled={brightness === 0}><Minus size={28} aria-hidden="true" /></button>
        <label className={styles.rangeWrap}>
          <span className={styles.srOnly}>조명 밝기</span>
          <input type="range" min={0} max={100} step={1} value={brightness} onChange={(event) => change(Number(event.target.value))}
            aria-valuetext={`${brightness}퍼센트`} style={{ "--brightness": `${brightness}%` } as CSSProperties} />
        </label>
        <button className={styles.stepButton} aria-label="조명 밝기 10% 높이기" onClick={() => change(Math.min(100, brightness + 10))} disabled={brightness === 100}><Plus size={28} aria-hidden="true" /></button>
        <output className={styles.brightnessValue} aria-label="설정 밝기">{brightness}<small>%</small></output>
      </div>
      <div className={styles.lightBottom}><span>밝기 빠르게 선택</span><div className={styles.presets}>
        {[30, 60, 100].map((value) => <button key={value} aria-pressed={brightness === value} onClick={() => change(value)}>{value}%</button>)}
      </div></div>
    </section>
  );
}

function DeveloperModal({ enabled, setEnabled, onClose, onTest, studyState }: {
  enabled: boolean; setEnabled: (enabled: boolean) => void; onClose: () => void;
  onTest: Props["onTest"]; studyState: StudyState;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.querySelector<HTMLButtonElement>("button")?.focus();
    return () => previous?.focus();
  }, []);
  const trapFocus = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") onClose();
    if (event.key !== "Tab") return;
    const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const first = buttons[0], last = buttons.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
  };
  return <div className={styles.modalBackdrop}><div ref={dialog} className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="developer-title" onKeyDown={trapFocus}>
    <div className={styles.modalHeader}><div><p className={styles.eyebrow}>SYSTEM CHECK</p><h2 id="developer-title">개발자 모드</h2></div><button className={styles.stepButton} aria-label="개발자 모드 닫기" onClick={onClose}><X size={28} /></button></div>
    <button className={styles.developerToggle} role="switch" aria-checked={enabled} onClick={() => setEnabled(!enabled)}><span>감지 테스트 사용</span><strong>{enabled ? "ON" : "OFF"}</strong></button>
    <p className={styles.helper}>실제 학습 중에만 수동 감지 테스트가 작동해요.</p>
    <div className={styles.testButtons}>{([
      ["자세 이상 테스트", ["posture"]], ["졸음 테스트", ["drowsiness"]], ["자세 + 졸음 동시 테스트", ["posture", "drowsiness"]],
    ] as [string, DetectionType[]][]).map(([label, types]) => <button key={label} className={styles.secondaryButton} disabled={!enabled || studyState !== "studying"} onClick={() => onTest(types)}>{label}</button>)}</div>
  </div></div>;
}
