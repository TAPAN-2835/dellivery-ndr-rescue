"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "@/components/theme/theme-provider";
import type { MagicBentoItem } from "@/components/reactbits/MagicBento";

const MagicBento = dynamic(() => import("@/components/reactbits/MagicBento"), {
  ssr: false,
  loading: () => (
    <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className={`rounded-2xl border border-border bg-surface-elevated animate-pulse ${
            i === 2 || i === 3 ? "md:col-span-2 h-[412px]" : "h-[200px]"
          }`}
        />
      ))}
    </div>
  ),
});

export function LandingMagicBento() {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  const items: MagicBentoItem[] = React.useMemo(
    () => [
      {
        label: "Telemetry",
        title: "Rescue Analytics",
        description: "Track verified recoveries, response rates, and estimated RTO cost avoided.",
        visual: "analytics",
      },
      {
        label: "Operations",
        title: "Command Center",
        description: "Unified live view across open NDRs, retries, and escalations.",
        visual: "dashboard",
      },
      {
        label: "Human + AI",
        title: "Multilingual Collaboration",
        description:
          "AI handles EN, हिंदी, Hinglish, and தமிழ் conversations seamlessly — operators take over in one click with full context.",
        visual: "collaboration",
        colSpan: 2,
        rowSpan: 2,
      },
      {
        label: "Orchestration",
        title: "Verified Automation",
        description:
          "Deterministic state machine validates dates, checks pincode serviceability, and runs idempotent TMS write-backs.",
        visual: "automation",
        colSpan: 2,
        rowSpan: 2,
      },
      {
        label: "Channels",
        title: "TMS & Voice Integration",
        description: "Connects sandbox TMS, Supabase, Gemini AI, and Twilio voice fallback.",
        visual: "integration",
      },
      {
        label: "Safety",
        title: "PII Masking & STOP",
        description: "Redacts phones and addresses before prompts; enforces opt-outs globally.",
        visual: "security",
      },
    ],
    []
  );

  return (
    <MagicBento
      items={items}
      columns={4}
      rowHeight={200}
      gap={12}
      radius={20}
      theme={isDark ? "dark" : "light"}
      // Forest & sage glow tuned to Porcelain & Forest / Deep Moss & Graphite
      glowColor={isDark ? "139, 174, 155" : "25, 60, 53"}
      enableBorderGlow
      enableSpotlight
      spotlightRadius={300}
      clickEffect
      textAutoHide
      intro
    />
  );
}
