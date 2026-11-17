"use client";

import { useEffect, useState } from "react";
import { API_BASE_URL, extractErrorMessage } from "../../lib/api";
import { resultIdFromHash } from "../../lib/studyResults";
import type { PublicStudyResult } from "../../lib/studyResults";

const duration = (seconds: number) => `${Math.floor(seconds / 3600)}시간 ${Math.floor(seconds % 3600 / 60)}분 ${seconds % 60}초`;
const clock = (value: string) => new Date(value).toLocaleString("ko-KR");

export default function StudyResultPage() {
  const [data, setData] = useState<PublicStudyResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const reload = () => setRetry((value) => value + 1);
    window.addEventListener("hashchange", reload);
    return () => window.removeEventListener("hashchange", reload);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const id = resultIdFromHash(window.location.hash);
    async function load() {
      setLoading(true);
      setError(null);
      setData(null);
      try {
        if (!id) throw new Error("유효한 학습 결과 QR을 스캔해 주세요.");
        const response = await fetch(`${API_BASE_URL}/api/v1/study-results/${id}`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), cache: "no-store",
        });
        const body = await response.json();
        if (!response.ok) throw new Error(extractErrorMessage(body, "결과를 불러오지 못했습니다."));
        if (!controller.signal.aborted) setData(body.data);
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : "결과를 불러오지 못했습니다.");
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [retry]);

  return (
    <main className="min-h-screen bg-[#080b10] px-5 py-10 text-white sm:py-16">
      <div className="mx-auto max-w-2xl">
        <p className="text-sm tracking-widest text-white/50">SMART SEAT</p>
        <h1 className="mt-3 text-3xl font-bold">오늘의 학습 기록</h1>
        {loading && <p className="mt-10 text-white/70" role="status">결과를 불러오고 있어요…</p>}
        {error && <div className="mt-10 rounded-2xl border border-white/15 p-6">
          <p role="alert">{error}</p>
          <button onClick={() => setRetry((value) => value + 1)} className="mt-5 min-h-12 rounded-xl bg-white px-5 font-semibold text-black">다시 확인</button>
        </div>}
        {data && <>
          <section className="mt-8 rounded-3xl border border-white/15 bg-white/5 p-6 sm:p-8">
            <p className="text-white/60">{data.result.study_date}</p>
            <h2 className="mt-3 text-sm text-white/60">총 학습 시간</h2>
            <p className="mt-2 text-3xl font-bold sm:text-4xl">{duration(data.result.total_study_seconds)}</p>
            <dl className="mt-8 grid grid-cols-2 gap-4">
              <div><dt className="text-white/60">자세 알림</dt><dd className="mt-2 text-2xl font-bold">{data.result.posture_warning_count}회</dd></div>
              <div><dt className="text-white/60">졸음 알림</dt><dd className="mt-2 text-2xl font-bold">{data.result.drowsiness_count}회</dd></div>
            </dl>
            <p className="mt-6 text-sm text-white/60">시작 {clock(data.result.start_time)}<br />종료 {clock(data.result.end_time)}</p>
          </section>
          <p className="mt-6 leading-7 text-white/70">앱에서 같은 QR을 스캔하고 로그인하면 내 계정에 기록을 저장할 수 있어요. 계정에 저장한 뒤에는 앱에서 확인해 주세요.</p>
          <p className="mt-3 text-sm text-white/50">조회 가능: {clock(data.expires_at)}</p>
          <section className="mt-10">
            <h2 className="text-xl font-semibold">감지 기록</h2>
            {data.result.detection_logs.length ? <ul className="mt-4 divide-y divide-white/10">
              {data.result.detection_logs.map((log, index) => <li key={`${log.time}-${index}`} className="flex justify-between gap-4 py-3 text-sm">
                <span>{log.type === "posture" ? "자세 알림" : "졸음 알림"}</span><time dateTime={log.time} className="text-white/60">{clock(log.time)}</time>
              </li>)}
            </ul> : <p className="mt-4 text-white/60">감지된 알림이 없어요.</p>}
          </section>
        </>}
      </div>
    </main>
  );
}
