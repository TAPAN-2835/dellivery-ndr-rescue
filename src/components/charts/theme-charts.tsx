"use client";

import * as React from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const PIE_COLORS = [
  "var(--chart-1)",
  "var(--chart-3)",
  "var(--chart-2)",
  "var(--chart-4)",
  "var(--chart-5)",
];

function ChartTooltip({
  active,
  payload,
  label,
  valuePrefix = "",
  valueSuffix = "",
}: {
  active?: boolean;
  payload?: Array<{ name?: string; value?: number; color?: string }>;
  label?: string;
  valuePrefix?: string;
  valueSuffix?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-lg">
      {label && (
        <p className="mb-1 text-[11px] font-semibold text-foreground">{label}</p>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: entry.color ?? "var(--chart-1)" }}
              />
              {entry.name}
            </span>
            <span className="font-semibold tabular-nums text-foreground">
              {valuePrefix}
              {typeof entry.value === "number"
                ? entry.value.toLocaleString("en-IN", { maximumFractionDigits: 2 })
                : entry.value}
              {valueSuffix}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function TrendAreaChart({
  data,
  dataKey,
  secondaryKey,
  primaryLabel = "Primary",
  secondaryLabel = "Secondary",
  valuePrefix = "",
  height = 240,
}: {
  data: Array<Record<string, string | number>>;
  dataKey: string;
  secondaryKey?: string;
  primaryLabel?: string;
  secondaryLabel?: string;
  valuePrefix?: string;
  height?: number;
}) {
  const gradId = React.useId().replace(/:/g, "");

  if (data.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground"
      >
        No trend data recorded yet.
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
          <defs>
            <linearGradient id={`${gradId}_p`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor="var(--chart-1)" stopOpacity={0.22} />
              <stop offset="95%" stopColor="var(--chart-1)" stopOpacity={0.01} />
            </linearGradient>
            {secondaryKey && (
              <linearGradient id={`${gradId}_s`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--chart-3)" stopOpacity={0.2} />
                <stop offset="95%" stopColor="var(--chart-3)" stopOpacity={0.01} />
              </linearGradient>
            )}
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            content={<ChartTooltip valuePrefix={valuePrefix} />}
            cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }}
          />
          <Area
            type="monotone"
            dataKey={dataKey}
            name={primaryLabel}
            stroke="var(--chart-1)"
            strokeWidth={2}
            fill={`url(#${gradId}_p)`}
            activeDot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--surface)", strokeWidth: 2 }}
          />
          {secondaryKey && (
            <Area
              type="monotone"
              dataKey={secondaryKey}
              name={secondaryLabel}
              stroke="var(--chart-3)"
              strokeWidth={1.75}
              fill={`url(#${gradId}_s)`}
              activeDot={{ r: 4, fill: "var(--chart-3)", stroke: "var(--surface)", strokeWidth: 2 }}
            />
          )}
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MetricBarChart({
  data,
  dataKey = "value",
  name = "Value",
  valuePrefix = "",
  valueSuffix = "",
  colorVar = "var(--chart-1)",
  horizontal = false,
  height = 240,
}: {
  data: Array<{ label: string; value: number; [k: string]: string | number }>;
  dataKey?: string;
  name?: string;
  valuePrefix?: string;
  valueSuffix?: string;
  colorVar?: string;
  horizontal?: boolean;
  height?: number;
}) {
  if (data.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground"
      >
        No data points available.
      </div>
    );
  }

  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {horizontal ? (
          <BarChart
            data={data}
            layout="vertical"
            margin={{ top: 4, right: 16, left: 8, bottom: 0 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" horizontal={false} />
            <XAxis
              type="number"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={110}
              tick={{ fontSize: 11, fill: "var(--foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<ChartTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />}
              cursor={{ fill: "var(--muted)", opacity: 0.4 }}
            />
            <Bar
              dataKey={dataKey}
              name={name}
              fill={colorVar}
              radius={[0, 4, 4, 0]}
              barSize={18}
            />
          </BarChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              content={<ChartTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />}
              cursor={{ fill: "var(--muted)", opacity: 0.4 }}
            />
            <Bar
              dataKey={dataKey}
              name={name}
              fill={colorVar}
              radius={[4, 4, 0, 0]}
              maxBarSize={32}
            />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}

export function OutcomeDonutChart({
  data,
  height = 220,
}: {
  data: Array<{ label: string; value: number }>;
  height?: number;
}) {
  const nonZero = data.filter((d) => d.value > 0);
  const total = nonZero.reduce((sum, d) => sum + d.value, 0);

  if (nonZero.length === 0) {
    return (
      <div
        style={{ height }}
        className="flex items-center justify-center rounded-md border border-dashed border-border text-xs text-muted-foreground"
      >
        No outcomes recorded yet.
      </div>
    );
  }

  return (
    <div className="flex flex-col sm:flex-row items-center gap-4">
      <div style={{ width: 170, height: 170 }} className="shrink-0">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={nonZero}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              innerRadius={52}
              outerRadius={76}
              paddingAngle={2}
              stroke="var(--surface)"
              strokeWidth={2}
            >
              {nonZero.map((_, idx) => (
                <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip content={<ChartTooltip />} />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="flex-1 w-full space-y-2 text-xs">
        {nonZero.slice(0, 6).map((item, idx) => {
          const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
          return (
            <div key={item.label} className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  className="h-2.5 w-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                />
                <span className="truncate capitalize text-foreground/90">
                  {item.label}
                </span>
              </span>
              <span className="tabular-nums text-muted-foreground shrink-0">
                {item.value.toLocaleString("en-IN")} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
