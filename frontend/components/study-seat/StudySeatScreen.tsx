"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import {
  ArrowRight, Check, Clock3, Lightbulb, Pause, Play,
  ScanFace, Settings, Sparkles, Square, UserRound, X,
} from "lucide-react";
import { ConnectionBadge } from "../dashboard/ConnectionBadge";
import type { DetectionType, StudyState } from "../../scenarios/studySeatEngine";
import styles from "./StudySeatScreen.module.css";

interface Props {
  session: {
    studyState: StudyState; studySeconds: number; counting: boolean;
    canResume: boolean; resuming: boolean; status: string;
    recalibrating: boolean; manualPause: boolean; slumped: boolean; canRecalibrate: boolean;
    lastDetection: DetectionType | "both" | null;
  };
  connected: boolean;
  currentTime: string;
  light: { on: boolean; brightness: number; toggle: () => void; change: (value: number) => void };
  controlError: string | null;
  calibrationError: string | null;
  postureCount: number;
  drowsinessCount: number;
  qrUrl: string | null;
  resultSaving: boolean;
  resultError: string | null;
  resultExpiresAt: string | null;
  onResultRetry: () => void;
  onStart: () => void;
  onResume: () => void;
  onPause: () => void;
  onRecalibrate: () => void;
  onFinish: () => void;
  onReset: () => void;
  onCancel: () => void;
  onRetry: () => void;
  onTest: (types: DetectionType[]) => void;
  sleeping: boolean;
  onActivity: () => void;
}

function formatTime(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60]
    .map((value) => String(value).padStart(2, "0")).join(":");
}

export function StudySeatScreen(props: Props) {
  const { session, connected, currentTime, light, controlError, calibrationError } = props;
  const {
    studyState, studySeconds, counting, canResume, resuming, status, lastDetection,
    recalibrating, manualPause, slumped, canRecalibrate,
  } = session;
  const [showDeveloper, setShowDeveloper] = useState(false);
  const [developerMode, setDeveloperMode] = useState(false);
  const paused = studyState === "paused" || resuming;
  const calibrating = studyState === "calibrating" && !resuming;
  const title = studyState === "idle" ? "스마트 좌석"
    : recalibrating ? "자세 재보정"
    : paused ? "학습 일시정지" : calibrating ? "자세 확인"
    : studyState === "finished" ? "오늘의 학습 기록" : "학습 중";

  return (
    <main className={`${styles.screen} ${studyState === "studying" && lastDetection ? styles.warning : ""}`}
      onPointerDownCapture={props.sleeping ? undefined : props.onActivity}>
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
                <div className={styles.welcomeIcon}><UserRound size={52} strokeWidth={1.4} aria-hidden="true" /></div>
                <h1 id="welcome-title" className={styles.welcomeTitle}>학습을 시작해보세요</h1>
                <p className={styles.description}>편안한 자세로, 나의 학습에 집중하세요.</p>
                <button className={styles.primaryButton} onClick={props.onStart} disabled={!connected}>
                  <Play size={28} fill="currentColor" aria-hidden="true" />학습 시작
                </button>
                {!connected && <p className={styles.helper} role="status">시스템 연결을 기다리고 있어요.</p>}
              </div>
            </section>
          )}

          {(calibrating || paused) && (
            <section className={styles.intermission} aria-labelledby="session-title">
              <div className={styles.stateIcon}>{calibrating || resuming ? <ScanFace size={50} aria-hidden="true" /> : <Pause size={46} aria-hidden="true" />}</div>
              <h1 id="session-title">{calibrating || resuming ? "편안한 자세를 잡아주세요" : manualPause ? "학습을 잠시 멈췄어요" : "학습이 일시정지됐어요"}</h1>
              <p className={styles.description}>{!connected ? "시스템 연결을 기다리고 있어요." : calibrating || resuming ? "정면의 카메라를 바라봐 주세요." : canResume ? "준비되면 학습을 이어가세요." : "자리에 앉아 카메라를 바라봐 주세요."}</p>
              {paused && !resuming && <p className={styles.pausedTime} aria-label={`기록된 학습 시간 ${formatTime(studySeconds)}`}>{formatTime(studySeconds)}</p>}
              <p className={styles.srOnly} role="status">{status}</p>
              {paused && !resuming && <button className={styles.primaryButton} onClick={props.onResume} disabled={!canResume}>
                <Play size={28} fill="currentColor" aria-hidden="true" />학습 재개
              </button>}
              {(calibrationError || controlError) && <p className={styles.error} role="alert">{calibrationError || controlError}</p>}
              <div className={styles.inlineActions}>
                {(calibrating || resuming) && <button className={styles.textButton} onClick={props.onRetry}>다시 확인</button>}
                <button className={styles.textButton} onClick={calibrating ? props.onCancel : props.onFinish}>{calibrating ? "취소" : "학습 종료"}</button>
              </div>
            </section>
          )}

          {studyState === "studying" && (
            <section className={styles.workspace} aria-label="학습 화면">
              <div className={styles.timerArea}>
                <p className={styles.sectionLabel}><span className={counting ? styles.liveDot : styles.statusDot} />{counting ? "학습 시간" : "일시정지"}</p>
                <h1 className={styles.timer} aria-label={`학습 시간 ${formatTime(studySeconds)}`}>{formatTime(studySeconds)}</h1>
                <p className={counting ? styles.srOnly : styles.sessionStatus} role="status">{status}</p>
                <div className={styles.feedbackArea} aria-live="polite">
                  {lastDetection && <p className={styles.feedback}>{lastDetection === "both" ? "자세와 졸음이 감지됐어요. 잠시 자세를 바로잡아 주세요."
                    : lastDetection === "posture" ? (slumped ? "얼굴이 보이지 않아요. 고개를 들고 자세를 바로 해 주세요." : "자세가 흐트러졌어요. 편안하게 등을 펴주세요.") : "졸음이 감지됐어요. 잠시 눈을 쉬어주세요."}</p>}
                  {controlError && <p className={styles.error} role="alert">{controlError}</p>}
                </div>
                <div className={styles.inlineActions}>
                  <button className={styles.secondaryButton} onClick={props.onPause}>
                    <Pause size={22} aria-hidden="true" />일시정지
                  </button>
                  <button className={styles.secondaryButton} onClick={props.onRecalibrate} disabled={!canRecalibrate}
                    title={canRecalibrate ? "지금 자세를 새 기준으로 잡아요" : "카메라에 얼굴이 보일 때 사용할 수 있어요"}>
                    <ScanFace size={22} aria-hidden="true" />자세 재보정
                  </button>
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
                <div className={styles.qrCode}>
                  {props.qrUrl ? <Image src={props.qrUrl} alt="학습 결과 QR 코드" width={320} height={320} unoptimized />
                    : <p role="status">{props.resultSaving ? "학습 기록을 저장하고 있어요…" : "QR 코드를 준비하지 못했어요."}</p>}
                </div>
                <h2>나의 학습 기록 가져가기</h2>
                <p>스캔하면 결과를 확인하고, 앱에서 내 계정에 저장할 수 있어요.</p>
                {props.resultExpiresAt && <p>조회 가능: {new Date(props.resultExpiresAt).toLocaleString("ko-KR")}</p>}
                {props.resultError && <>
                  <p className={styles.error} role="alert">{props.resultError}</p>
                  <button className={styles.textButton} onClick={props.onResultRetry} disabled={props.resultSaving}>저장 다시 시도</button>
                </>}
              </div>
            </section>
          )}
        </div>

        <footer className={styles.footer}>
          <button className={styles.settingsButton} aria-label="개발자 모드" title="개발자 모드" onClick={() => setShowDeveloper(true)}><Settings size={23} aria-hidden="true" /></button>
          {studyState === "finished" && <span className={styles.footerNote}>AI 스마트 학습 좌석</span>}
          {studyState === "studying" && <button className={`${styles.finishButton} ${styles.endSessionButton}`} onClick={props.onFinish}><Square size={20} fill="currentColor" aria-hidden="true" />학습 종료</button>}
          {studyState === "finished" && <button className={styles.finishButton} onClick={props.onReset}>처음으로<ArrowRight size={24} aria-hidden="true" /></button>}
        </footer>
      </div>
      {props.sleeping && (
        // 잠든 동안에는 화면 전체를 덮어서, 깨우려고 누른 터치가 아래 버튼에 닿지 않게 한다.
        <div className={styles.sleep} role="button" tabIndex={0} aria-label="화면 켜기"
          onClick={props.onActivity}
          onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") props.onActivity(); }}>
          <time className={styles.sleepClock} suppressHydrationWarning>{currentTime ? currentTime.slice(0, 5) : "--:--"}</time>
          <p className={styles.sleepHint}>자리에 앉으면 다시 켜져요</p>
        </div>
      )}
      {showDeveloper && <DeveloperModal enabled={developerMode} setEnabled={setDeveloperMode} onClose={() => setShowDeveloper(false)} onTest={props.onTest} studyState={studyState} />}
    </main>
  );
}

function LightControls({ on, brightness, toggle, change }: Props["light"]) {
  return (
    <section className={styles.lightPanel} aria-label="학습 조명" data-on={on}>
        <button type="button" role="switch" aria-checked={on} aria-label="학습 조명 전원" title={on ? "조명 끄기" : "조명 켜기"} onClick={toggle} className={styles.powerButton}>
          <Lightbulb size={25} strokeWidth={1.7} aria-hidden="true" />
          <span>{on ? "켜짐" : "꺼짐"}</span>
          <span className={styles.switchTrack} aria-hidden="true"><span /></span>
        </button>
        <label className={styles.rangeWrap}>
          <span className={styles.srOnly}>조명 밝기</span>
          <input type="range" min={0} max={100} step={1} value={brightness} disabled={!on} onChange={(event) => { if (on) change(Number(event.target.value)); }}
            aria-valuetext={`${brightness}퍼센트`} style={{ "--brightness": `${brightness}%` } as CSSProperties} />
        </label>
        <output className={styles.brightnessValue} aria-label={on ? "설정 밝기" : "조명 꺼짐"}>{on ? brightness : "—"}{on && <small>%</small>}</output>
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
