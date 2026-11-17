import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "학습 결과 | 스마트 학습 좌석",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function ResultsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
