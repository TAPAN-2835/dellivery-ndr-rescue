"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Counter from "@/components/reactbits/Counter";
import AnimatedList, {
  type AnimatedListItem,
} from "@/components/reactbits/AnimatedList";
import GlareHover from "@/components/reactbits/GlareHover";
import { useTheme } from "@/components/theme/theme-provider";
import { formatDateTimeIst } from "@/lib/utils";
import type { ShipmentEventRow } from "@/lib/types/database";

export function KpiCounter({
  value,
  prefix,
  suffix,
  decimals = 0,
  locale = "en-IN",
  fontSize = 26,
  className,
}: {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  locale?: string;
  fontSize?: number;
  className?: string;
}) {
  return (
    <Counter
      value={value}
      locale={locale}
      decimals={decimals}
      prefix={prefix}
      suffix={suffix}
      duration={0.65}
      bounce={0.1}
      motionBlur={false}
      intro
      tabular
      fontSize={fontSize}
      fontWeight={600}
      textColor="var(--foreground)"
      className={className}
    />
  );
}

export function SubtleGlareCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <GlareHover
      width="100%"
      height="100%"
      background="var(--card)"
      borderRadius="0.5rem"
      borderColor="var(--border)"
      glareColor={isDark ? "#8BAE9B" : "#193C35"}
      glareOpacity={isDark ? 0.14 : 0.08}
      glareAngle={-32}
      glareSize={220}
      variant="sheen"
      mode="hover"
      transitionDuration={650}
      className={className}
    >
      {children}
    </GlareHover>
  );
}

export function RecentActivityAnimatedList({
  events,
}: {
  events: ShipmentEventRow[];
}) {
  const router = useRouter();
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  const items: AnimatedListItem[] = React.useMemo(
    () =>
      events.map((ev) => ({
        id: ev.id,
        title: `${ev.awb} · ${ev.event_type.replaceAll("_", " ").toLowerCase()}`,
        description: ev.detail_masked ?? `Source: ${ev.source}`,
        meta: formatDateTimeIst(ev.occurred_at),
      })),
    [events]
  );

  if (events.length === 0) {
    return (
      <p className="text-xs text-muted-foreground py-4">
        No operational events recorded yet.
      </p>
    );
  }

  return (
    <AnimatedList
      items={items}
      enableArrowNavigation
      loop={false}
      animation="slide"
      animateOnce
      stagger={0.035}
      showGradients
      theme={isDark ? "dark" : "light"}
      accentColor={isDark ? "#8BAE9B" : "#193C35"}
      maxHeight={340}
      onItemSelect={(_, index) => {
        const target = events[index];
        if (target?.awb) {
          router.push(`/shipments/${encodeURIComponent(target.awb)}`);
        }
      }}
    />
  );
}
