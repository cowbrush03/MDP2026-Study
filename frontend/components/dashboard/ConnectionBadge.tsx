import { Wifi, WifiOff } from "lucide-react";

export function ConnectionBadge({ connected }: { connected: boolean }) {
  const Icon = connected ? Wifi : WifiOff;
  return (
    <span className={`inline-flex items-center gap-2.5 rounded-full border px-4 py-2.5 text-lg font-semibold ${
      connected ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200"
        : "border-slate-400/20 bg-slate-400/10 text-slate-300"
    }`} role="status" title={connected ? "시스템 연결됨" : "연결 대기 중"}>
      <Icon size={23} aria-hidden="true" />
      <span className="sr-only">{connected ? "시스템 연결됨" : "연결 대기 중"}</span>
    </span>
  );
}
