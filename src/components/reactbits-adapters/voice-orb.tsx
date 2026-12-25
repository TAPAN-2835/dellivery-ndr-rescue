"use client";

import * as React from "react";
import dynamic from "next/dynamic";
import { useTheme } from "@/components/theme/theme-provider";

const SignalOrb = dynamic(() => import("@/components/reactbits/SignalOrb"), {
  ssr: false,
  loading: () => (
    <div className="h-24 w-24 rounded-full border border-border bg-primary-soft/60" />
  ),
});

export function VoiceSignalOrb({
  twilioConfigured,
  activeCallsCount,
}: {
  twilioConfigured: boolean;
  activeCallsCount: number;
}) {
  const { theme, mounted } = useTheme();
  const [reducedMotion, setReducedMotion] = React.useState(true);

  React.useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const isDark = mounted && theme === "dark";
  // Only animate as active when Twilio is live AND real active calls exist!
  const orbState =
    twilioConfigured && activeCallsCount > 0 ? "listening" : "idle";

  return (
    <div className="flex flex-col items-center justify-center gap-2">
      <SignalOrb
        state={orbState}
        size={92}
        color={isDark ? "#8BAE9B" : "#193C35"}
        highlight={isDark ? "#D09570" : "#C47A55"}
        speed={orbState === "idle" ? 0.35 : 0.9}
        intensity={orbState === "idle" ? 0.55 : 0.9}
        followPointer={!reducedMotion}
        paused={reducedMotion}
        ariaLabel={
          orbState === "listening"
            ? `${activeCallsCount} active voice call`
            : twilioConfigured
              ? "Voice fallback ready (idle)"
              : "Twilio voice unconfigured (idle)"
        }
      />
      <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-muted-foreground">
        {orbState === "listening"
          ? `${activeCallsCount} live call`
          : twilioConfigured
            ? "Ready · Idle"
            : "Standby · Unconfigured"}
      </span>
    </div>
  );
}
