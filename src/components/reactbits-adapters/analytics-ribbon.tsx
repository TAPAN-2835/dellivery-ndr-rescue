"use client";

import * as React from "react";
import ActivityRibbon, {
  type ActivityPoint,
} from "@/components/reactbits/ActivityRibbon";
import { useTheme } from "@/components/theme/theme-provider";

export function AnalyticsActivityRibbon({
  data,
  label = "Daily NDR Volume",
  unit = "NDRs",
  color,
}: {
  data: ActivityPoint[];
  label?: string;
  unit?: string;
  color?: string;
}) {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  if (data.length < 2) {
    return (
      <div className="flex h-32 items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground">
        At least 2 daily data points are required for interactive ribbon scrubbing.
      </div>
    );
  }

  return (
    <div className="w-full overflow-x-auto">
      <ActivityRibbon
        data={data}
        label={label}
        unit={unit}
        color={color ?? (isDark ? "#8BAE9B" : "#193C35")}
        width={640}
        height={160}
        showGrid
        showDelta
        rounded
        showRange
        formatValue={(v) => Math.round(v).toLocaleString("en-IN")}
        className="mx-auto"
      />
    </div>
  );
}
