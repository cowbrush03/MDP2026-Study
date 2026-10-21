// frontend/app/page.tsx
"use client";

import {
  Activity,
  Bell,
  CheckCircle2,
  ChevronRight,
  Cpu,
  Grid2X2,
  Lightbulb,
  Radio,
  Settings2,
  ShieldCheck,
  Terminal,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import Link from "next/link";
import React from "react";

import SlotGrid from "@/components/kit/SlotGrid";
import VisionLogCard from "@/components/kit/VisionLogCard";
import { useScenario } from "@/lib/scenario";

// =============================================================================
// Environment
// =============================================================================

const TEAM_NAME =
  process.env.NEXT_PUBLIC_TEAM_NAME || "우리 팀 IoT 시스템";

const TEAM_TAGLINE =
  process.env.NEXT_PUBLIC_TEAM_TAGLINE ||
  "IoT 기반 실시간 좌석 관리 및 학습환경 최적화 시스템";

// =============================================================================
// Types
// =============================================================================

type IconType = React.ElementType;

type NavItem = {
  label: string;
  icon: IconType;
  href: string;
};

// =============================================================================
// Navigation
// =============================================================================

const NAV_ITEMS: NavItem[] = [
  {
    label: "Overview",
    icon: Activity,
    href: "#overview",
  },
  {
    label: "Seat Grid",
    icon: Grid2X2,
    href: "#seats",
  },
  {
    label: "Environment",
    icon: Lightbulb,
    href: "#environment",
  },
  {
    label: "System",
    icon: Cpu,
    href: "#system",
  },
];

// =============================================================================
// Notice Styles
// =============================================================================

const NOTICE_STYLES = {
  info: {
    container: "border-slate-200 bg-slate-50 text-slate-700",
    icon: "text-slate-500",
  },
  success: {
    container: "border-emerald-200 bg-emerald-50 text-emerald-700",
    icon: "text-emerald-600",
  },
  warn: {
    container: "border-amber-200 bg-amber-50 text-amber-700",
    icon: "text-amber-600",
  },
  alert: {
    container: "border-rose-200 bg-rose-50 text-rose-700",
    icon: "text-rose-600",
  },
} as const;

// =============================================================================
// Shared UI
// =============================================================================

function ConnectionStatus({
  connected,
  compact = false,
}: {
  connected: boolean;
  compact?: boolean;
}) {
  return (
    <div
      className={`inline-flex items-center gap-2 rounded-full border ${
        compact ? "px-3 py-1.5" : "px-3.5 py-2"
      } ${
        connected
          ? "border-emerald-200 bg-emerald-50 text-emerald-700"
          : "border-amber-200 bg-amber-50 text-amber-700"
      }`}
    >
      {connected ? (
        <Wifi
          size={compact ? 14 : 15}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      ) : (
        <WifiOff
          size={compact ? 14 : 15}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      )}

      <span className={compact ? "text-xs font-medium" : "text-sm font-medium"}>
        {connected ? "실시간 연결됨" : "연결 대기 중"}
      </span>
    </div>
  );
}

function SectionHeader({
  icon: Icon,
  title,
  description,
  right,
}: {
  icon: IconType;
  title: string;
  description?: string;
  right?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-4">
      <div className="flex min-w-0 items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600">
          <Icon size={17} strokeWidth={1.8} aria-hidden="true" />
        </div>

        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-slate-900">
            {title}
          </h2>

          {description && (
            <p className="mt-0.5 truncate text-xs leading-5 text-slate-500">
              {description}
            </p>
          )}
        </div>
      </div>

      {right}
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  description,
  accent = "default",
}: {
  icon: IconType;
  label: string;
  value: string;
  description: string;
  accent?: "default" | "success" | "warning";
}) {
  const valueClass =
    accent === "success"
      ? "text-emerald-600"
      : accent === "warning"
        ? "text-amber-600"
        : "text-slate-900";

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{label}</p>

          <p
            className={`mt-2 text-xl font-semibold tracking-tight ${valueClass}`}
          >
            {value}
          </p>

          <p className="mt-1 text-xs leading-5 text-slate-400">
            {description}
          </p>
        </div>

        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-50 text-slate-500">
          <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
        </div>
      </div>
    </div>
  );
}

function SystemRow({
  icon: Icon,
  label,
  value,
  valueClassName = "text-slate-700",
}: {
  icon: IconType;
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-slate-100 py-3 last:border-b-0">
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon
          size={15}
          className="shrink-0 text-slate-400"
          strokeWidth={1.8}
          aria-hidden="true"
        />

        <span className="truncate text-sm text-slate-500">{label}</span>
      </div>

      <span
        className={`shrink-0 text-sm font-medium ${valueClassName}`}
      >
        {value}
      </span>
    </div>
  );
}

// =============================================================================
// Smart Environment Summary
// =============================================================================

function EnvironmentSummary({
  sensorCount,
  actuatorCount,
  connected,
}: {
  sensorCount: number;
  actuatorCount: number;
  connected: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-50 text-slate-600">
              <Lightbulb
                size={18}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            </div>

            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Smart Learning Environment
              </h3>

              <p className="mt-0.5 text-xs leading-5 text-slate-500">
                학습공간의 IoT 상태와 환경을 통합 관리합니다.
              </p>
            </div>
          </div>
        </div>

        <ConnectionStatus connected={connected} compact />
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Sensor
            </span>

            <Activity
              size={16}
              className="text-slate-400"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </div>

          <p className="mt-3 text-lg font-semibold tracking-tight text-slate-900">
            {sensorCount}
          </p>

          <p className="mt-1 text-xs text-slate-400">
            연결된 센서
          </p>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Actuator
            </span>

            <Zap
              size={16}
              className="text-slate-400"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </div>

          <p className="mt-3 text-lg font-semibold tracking-tight text-slate-900">
            {actuatorCount}
          </p>

          <p className="mt-1 text-xs text-slate-400">
            연결된 액추에이터
          </p>
        </div>

        <div className="rounded-lg border border-slate-100 bg-slate-50/70 p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">
              Control
            </span>

            <Radio
              size={16}
              className="text-slate-400"
              strokeWidth={1.8}
              aria-hidden="true"
            />
          </div>

          <p className="mt-3 text-lg font-semibold tracking-tight text-slate-900">
            Real-time
          </p>

          <p className="mt-1 text-xs text-slate-400">
            WebSocket 상태 동기화
          </p>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-4">
        {connected ? (
          <CheckCircle2
            size={15}
            className="shrink-0 text-emerald-500"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        ) : (
          <WifiOff
            size={15}
            className="shrink-0 text-amber-500"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        )}

        <p className="text-xs text-slate-500">
          {connected
            ? "IoT 플랫폼과 실시간으로 연결되어 있습니다."
            : "백엔드 서버와의 연결을 기다리고 있습니다."}
        </p>
      </div>
    </div>
  );
}

// =============================================================================
// Notifications
// =============================================================================

function NotificationList({
  notices,
  dismissNotice,
}: {
  notices: Array<{
    id: number;
    level: "info" | "warn" | "alert" | "success";
    message: string;
  }>;
  dismissNotice: (id: number) => void;
}) {
  if (notices.length === 0) return null;

  return (
    <section aria-label="시스템 알림">
      <div className="mb-3 flex items-center gap-2">
        <Bell
          size={16}
          className="text-slate-500"
          strokeWidth={1.8}
          aria-hidden="true"
        />

        <h2 className="text-sm font-semibold text-slate-900">
          최근 알림
        </h2>

        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
          {notices.length}
        </span>
      </div>

      <div className="space-y-2">
        {notices.map((notice) => {
          const style =
            NOTICE_STYLES[notice.level] ?? NOTICE_STYLES.info;

          return (
            <div
              key={notice.id}
              className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 ${style.container}`}
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Bell
                  size={15}
                  className={`mt-0.5 shrink-0 ${style.icon}`}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />

                <p className="text-sm leading-5">
                  {notice.message}
                </p>
              </div>

              <button
                type="button"
                onClick={() => dismissNotice(notice.id)}
                aria-label="알림 닫기"
                className="shrink-0 rounded-md p-1 text-current opacity-60 transition-opacity hover:bg-black/5 hover:opacity-100"
              >
                <X
                  size={15}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}

// =============================================================================
// Main Page
// =============================================================================

export default function TeamDashboardPage() {
  const {
    slots,
    connected,
    notices,
    dismissNotice,
    setActuator,
  } = useScenario();

  const sensorCount = slots.filter(
    (slot) => slot.role !== "actuator",
  ).length;

  const actuatorCount = slots.filter(
    (slot) => slot.role === "actuator",
  ).length;

  return (
    <main className="min-h-screen bg-[#f8fafc] text-slate-900">
      {/* =====================================================================
          Header
          ===================================================================== */}

      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          {/* Brand */}
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Grid2X2
                size={17}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            </div>

            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-slate-900">
                Smart Learning Space
              </p>

              <p className="hidden truncate text-xs text-slate-400 sm:block">
                Integrated Management Dashboard
              </p>
            </div>
          </div>

          {/* Navigation */}
          <nav
            aria-label="주요 메뉴"
            className="hidden items-center gap-1 md:flex"
          >
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;

              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    item.href === "#overview"
                      ? "bg-slate-100 text-slate-900"
                      : "text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon
                    size={15}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />

                  <span>{item.label}</span>
                </a>
              );
            })}
          </nav>

          {/* Header Actions */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden sm:block">
              <ConnectionStatus connected={connected} compact />
            </div>

            <button
              type="button"
              aria-label="알림"
              className="relative flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Bell
                size={17}
                strokeWidth={1.8}
                aria-hidden="true"
              />

              {notices.length > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-rose-500"
                />
              )}
            </button>

            <Link
              href="/kit"
              aria-label="하드웨어 및 규칙 설정"
              className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Settings2
                size={17}
                strokeWidth={1.8}
                aria-hidden="true"
              />
            </Link>
          </div>
        </div>

        {/* Mobile Navigation */}
        <nav
          aria-label="모바일 주요 메뉴"
          className="border-t border-slate-100 md:hidden"
        >
          <div className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 py-2 sm:px-6">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;

              return (
                <a
                  key={item.href}
                  href={item.href}
                  className="flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-50 hover:text-slate-900"
                >
                  <Icon
                    size={14}
                    strokeWidth={1.8}
                    aria-hidden="true"
                  />

                  {item.label}
                </a>
              );
            })}
          </div>
        </nav>
      </header>

      {/* =====================================================================
          Main Content
          ===================================================================== */}

      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        {/* ===================================================================
            Overview / 3-second area
            =================================================================== */}

        <section
          id="overview"
          className="scroll-mt-24"
        >
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div className="min-w-0">
              <div className="mb-2 flex items-center gap-2">
                <span
                  className={`h-2 w-2 rounded-full ${
                    connected
                      ? "bg-emerald-500"
                      : "bg-amber-500"
                  }`}
                  aria-hidden="true"
                />

                <span className="text-xs font-medium text-slate-500">
                  {connected ? "LIVE SYSTEM" : "SYSTEM OFFLINE"}
                </span>
              </div>

              <h1 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                {TEAM_NAME}
              </h1>

              <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
                {TEAM_TAGLINE}
              </p>
            </div>

            <div className="sm:hidden">
              <ConnectionStatus connected={connected} />
            </div>

            <div className="hidden sm:block">
              <ConnectionStatus connected={connected} />
            </div>
          </div>

          {/* Key Metrics */}
          <div className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <MetricCard
              icon={Grid2X2}
              label="연결된 슬롯"
              value={`${slots.length}`}
              description="현재 시스템에 등록된 슬롯"
            />

            <MetricCard
              icon={Activity}
              label="센서"
              value={`${sensorCount}`}
              description="현재 연결된 센서"
            />

            <MetricCard
              icon={Zap}
              label="액추에이터"
              value={`${actuatorCount}`}
              description="현재 연결된 장치"
            />

            <MetricCard
              icon={Radio}
              label="시스템 상태"
              value={connected ? "Online" : "Offline"}
              description="실시간 WebSocket 연결"
              accent={connected ? "success" : "warning"}
            />
          </div>
        </section>

        {/* ===================================================================
            Notifications
            =================================================================== */}

        {notices.length > 0 && (
          <section className="mt-6">
            <NotificationList
              notices={notices}
              dismissNotice={dismissNotice}
            />
          </section>
        )}

        {/* ===================================================================
            Seat & Hardware — 핵심 콘텐츠
            =================================================================== */}

        <section
          id="seats"
          className="mt-10 scroll-mt-24"
        >
          <SectionHeader
            icon={Grid2X2}
            title="Seat & Hardware"
            description="현재 연결된 센서와 액추에이터의 실시간 상태"
            right={
              <div className="hidden items-center gap-3 sm:flex">
                <span className="flex items-center gap-1.5 text-xs text-slate-500">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-emerald-500"
                    aria-hidden="true"
                  />
                  Online
                </span>

                <span className="flex items-center gap-1.5 text-xs text-slate-400">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-slate-300"
                    aria-hidden="true"
                  />
                  Offline
                </span>
              </div>
            }
          />

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <SlotGrid
              slots={slots}
              onControl={setActuator}
              emptyHint={
                <>
                  라즈베리파이에서{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                    python daemon.py
                  </code>{" "}
                  를 실행하면{" "}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">
                    pi/slot_map.py
                  </code>
                  에 설정된 부품이 표시됩니다.
                </>
              }
            />
          </div>
        </section>

        {/* ===================================================================
            Environment
            =================================================================== */}

        <section
          id="environment"
          className="mt-10 scroll-mt-24"
        >
          <SectionHeader
            icon={Lightbulb}
            title="Learning Environment"
            description="학습공간의 환경 및 IoT 제어 상태"
            right={
              <Link
                href="/kit"
                className="hidden items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-600 transition-colors hover:border-slate-300 hover:text-slate-900 sm:flex"
              >
                <Settings2
                  size={14}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                Hardware & Rules
                <ChevronRight
                  size={13}
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
              </Link>
            }
          />

          <EnvironmentSummary
            sensorCount={sensorCount}
            actuatorCount={actuatorCount}
            connected={connected}
          />
        </section>

        {/* ===================================================================
            Vision
            =================================================================== */}

        <section className="mt-10">
          <SectionHeader
            icon={Radio}
            title="Vision Log"
            description="영상인식 시스템에서 수신한 이벤트"
          />

          <div className="rounded-xl border border-slate-200 bg-white p-4 sm:p-5">
            <VisionLogCard />
          </div>
        </section>

        {/* ===================================================================
            System
            =================================================================== */}

        <section
          id="system"
          className="mt-10 scroll-mt-24"
        >
          <SectionHeader
            icon={Cpu}
            title="System"
            description="현재 플랫폼 구성 및 연결 정보"
          />

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {/* Connection */}
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-2">
              <SystemRow
                icon={Wifi}
                label="Raspberry Pi"
                value={connected ? "Connected" : "Offline"}
                valueClassName={
                  connected
                    ? "text-emerald-600"
                    : "text-slate-400"
                }
              />

              <SystemRow
                icon={Cpu}
                label="Controller"
                value="Raspberry Pi 5"
              />

              <SystemRow
                icon={Radio}
                label="Communication"
                value="WebSocket"
              />
            </div>

            {/* Hardware */}
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-2">
              <SystemRow
                icon={Activity}
                label="Sensors"
                value={`${sensorCount}`}
              />

              <SystemRow
                icon={Zap}
                label="Actuators"
                value={`${actuatorCount}`}
              />

              <SystemRow
                icon={Grid2X2}
                label="Slots"
                value={`${slots.length}`}
              />
            </div>

            {/* Platform */}
            <div className="rounded-xl border border-slate-200 bg-white px-5 py-2">
              <SystemRow
                icon={Lightbulb}
                label="Lighting"
                value="RGB / PWM"
              />

              <SystemRow
                icon={ShieldCheck}
                label="Platform"
                value="IoT Kit"
              />

              <SystemRow
                icon={Terminal}
                label="Frontend"
                value="Next.js 16"
              />
            </div>
          </div>
        </section>
      </div>

      {/* =====================================================================
          Footer
          ===================================================================== */}

      <footer className="mt-12 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-6 lg:px-8">
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-slate-700">
              {TEAM_NAME}
            </p>

            <p className="mt-1 truncate text-xs text-slate-400">
              {TEAM_TAGLINE}
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs text-slate-400">
            <span>Next.js</span>
            <span aria-hidden="true">·</span>
            <span>FastAPI</span>
            <span aria-hidden="true">·</span>
            <span>MariaDB</span>
            <span aria-hidden="true">·</span>
            <span>Raspberry Pi 5</span>
          </div>
        </div>
      </footer>
    </main>
  );
}