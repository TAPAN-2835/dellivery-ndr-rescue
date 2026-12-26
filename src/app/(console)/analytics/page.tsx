import Link from "next/link";
import { Download, Info } from "lucide-react";
import { getAdvancedAnalytics } from "@/lib/db/analytics-queries";
import {
  DEFAULT_ESTIMATED_RTO_COST_INR,
  DEFAULT_ESTIMATED_VOICE_CALL_COST_INR,
} from "@/lib/analytics/engine";
import { formatInr, humanizeLanguage, humanizeReasonCode } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/primitives";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import {
  MetricBarChart,
  OutcomeDonutChart,
  TrendAreaChart,
} from "@/components/charts/theme-charts";
import { AnalyticsActivityRibbon } from "@/components/reactbits-adapters/analytics-ribbon";
import { KpiCounter } from "@/components/reactbits-adapters/dashboard-widgets";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<{
    dateFrom?: string;
    dateTo?: string;
    brand?: string;
    reason?: string;
    language?: string;
    action?: string;
    handler?: string;
    rtoCost?: string;
    voiceCost?: string;
  }>;
}

export default async function AnalyticsPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  const rtoCost = Number(sp.rtoCost) || DEFAULT_ESTIMATED_RTO_COST_INR;
  const voiceCost =
    sp.voiceCost !== undefined && sp.voiceCost !== ""
      ? Number(sp.voiceCost)
      : DEFAULT_ESTIMATED_VOICE_CALL_COST_INR;

  const handler =
    sp.handler === "ai" || sp.handler === "human" ? sp.handler : "all";

  const res = await getAdvancedAnalytics({
    dateFrom: sp.dateFrom || undefined,
    dateTo: sp.dateTo || undefined,
    brand: sp.brand || undefined,
    reason: sp.reason || undefined,
    language: sp.language || undefined,
    action: sp.action || undefined,
    handler,
    estimatedRtoCostInr: rtoCost,
    estimatedVoiceCallCostInr: voiceCost,
  });

  const { configured, error, data } = res;
  const { summary, brands } = data;
  const k = summary.kpis;
  const f = summary.financials;

  const exportQuery = (type: string) => {
    const qs = new URLSearchParams();
    qs.set("type", type);
    if (sp.dateFrom) qs.set("dateFrom", sp.dateFrom);
    if (sp.dateTo) qs.set("dateTo", sp.dateTo);
    if (sp.brand) qs.set("brand", sp.brand);
    if (sp.reason) qs.set("reason", sp.reason);
    if (sp.language) qs.set("language", sp.language);
    if (sp.action) qs.set("action", sp.action);
    if (handler !== "all") qs.set("handler", handler);
    qs.set("rtoCost", String(summary.filters.estimatedRtoCostInr));
    qs.set("voiceCost", String(summary.filters.estimatedVoiceCallCostInr));
    return `/api/ops/analytics/export?${qs.toString()}`;
  };

  const recentTrends = summary.trends.slice(-14);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Financial Impact &amp; Intelligence
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
            Analytics &amp; Savings
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Rescues count strictly verified TMS write-backs only. All financial
            figures are estimates based on configured assumptions.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {(["outcomes", "recovery", "brands", "costs"] as const).map((t) => (
            <Button key={t} asChild variant="outline" size="sm" className="h-8 text-xs capitalize">
              <a href={exportQuery(t)}>
                <Download className="h-3 w-3" />
                {t}
              </a>
            </Button>
          ))}
        </div>
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {error && <ErrorBanner message={error} />}

      {/* Filters + Cost Assumptions */}
      <Card className="p-4">
        <form method="GET" action="/analytics" className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            <Input type="date" name="dateFrom" defaultValue={sp.dateFrom ?? ""} aria-label="From date" className="text-xs" />
            <Input type="date" name="dateTo" defaultValue={sp.dateTo ?? ""} aria-label="To date" className="text-xs" />
            <Select name="brand" defaultValue={sp.brand ?? ""}>
              <option value="">All brands</option>
              {brands.map((b) => (
                <option key={b} value={b}>{b}</option>
              ))}
            </Select>
            <Select name="reason" defaultValue={sp.reason ?? ""}>
              <option value="">All NDR reasons</option>
              <option value="CUSTOMER_NOT_REACHABLE">Unreachable</option>
              <option value="ADDRESS_ISSUE">Address issue</option>
              <option value="FUTURE_DELIVERY_REQUESTED">Future delivery</option>
              <option value="CUSTOMER_REFUSED">Refused</option>
              <option value="COD_NOT_READY">COD not ready</option>
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-5 items-end">
            <Select name="language" defaultValue={sp.language ?? ""}>
              <option value="">All languages</option>
              <option value="en">English</option>
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
              <option value="ta">Tamil</option>
            </Select>
            <Select name="action" defaultValue={sp.action ?? ""}>
              <option value="">All outcomes</option>
              <option value="reattempt">Re-attempt</option>
              <option value="address_update">Address update</option>
              <option value="prepaid">Prepaid</option>
              <option value="rto">RTO</option>
              <option value="opt_out">Opt-out</option>
              <option value="unresolved">Unresolved</option>
            </Select>
            <Select name="handler" defaultValue={handler}>
              <option value="all">AI &amp; Human</option>
              <option value="ai">AI only</option>
              <option value="human">Human-assisted</option>
            </Select>
            <label className="space-y-1 text-[10px] font-semibold uppercase tracking-[0.04em] text-muted-foreground">
              Est. RTO Cost (₹/shipment)
              <Input type="number" name="rtoCost" min={0} step={5} defaultValue={summary.filters.estimatedRtoCostInr} className="h-9 text-xs tabular-nums" />
            </label>
            <div className="flex gap-2">
              <Button type="submit" size="sm" className="flex-1">Apply</Button>
              <Button asChild variant="outline" size="sm">
                <Link href="/analytics">Reset</Link>
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Estimated Financial Impact */}
      <Card className="border-success-border bg-success-soft/35">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle>Estimated Financial Impact</CardTitle>
              <CardDescription>
                Modeled estimates — not audited financial actuals
              </CardDescription>
            </div>
            <Badge variant="warning">
              <Info className="h-3 w-3" />
              ₹{summary.filters.estimatedRtoCostInr}/RTO (brief: ₹150–₹200)
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Stat
            label="Est. RTO Avoided"
            value={configured ? formatInr(f.estimatedRtoCostAvoidedInr) : "—"}
            numericValue={configured ? f.estimatedRtoCostAvoidedInr : null}
            prefix="₹"
            accent
          />
          <Stat label="Est. AI Spend" value={configured ? `₹${f.estimatedAiCostInr.toFixed(2)}` : "—"} />
          <Stat label="Est. Voice Spend" value={configured ? `₹${f.estimatedVoiceCostInr.toFixed(2)}` : "—"} />
          <Stat label="Total Op Cost" value={configured ? `₹${f.totalOperatingCostInr.toFixed(2)}` : "—"} />
          <Stat
            label="Est. Net Savings"
            value={configured ? formatInr(f.estimatedNetSavingsInr) : "—"}
            numericValue={configured ? f.estimatedNetSavingsInr : null}
            prefix="₹"
            accent
          />
          <Stat
            label="Cost / Rescue"
            value={f.costPerRescuedInr !== null ? `₹${f.costPerRescuedInr.toFixed(2)}` : "—"}
          />
        </CardContent>
      </Card>

      {/* All 14 Operational KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Stat label="Total NDRs" value={configured ? k.totalNdrShipments.toLocaleString("en-IN") : "—"} />
        <Stat label="Contacted" value={configured ? k.contactedCustomers.toLocaleString("en-IN") : "—"} />
        <Stat label="Responded" value={configured ? k.respondedCustomers.toLocaleString("en-IN") : "—"} />
        <Stat label="Rescued (Verified)" value={configured ? k.rescuedShipments.toLocaleString("en-IN") : "—"} />
        <Stat label="Confirmed RTO" value={configured ? k.confirmedRtoShipments.toLocaleString("en-IN") : "—"} />
        <Stat label="Unresolved" value={configured ? k.unresolvedShipments.toLocaleString("en-IN") : "—"} />
        <Stat label="Rescue %" value={k.rescuePercent !== null ? `${k.rescuePercent}%` : "—"} />
        <Stat label="First-Contact Res %" value={k.firstContactResolutionPercent !== null ? `${k.firstContactResolutionPercent}%` : "—"} />
        <Stat label="Avg / Median Time" value={k.avgResolutionMinutes !== null ? `${k.avgResolutionMinutes}m / ${k.medianResolutionMinutes ?? "—"}m` : "—"} />
        <Stat label="Reattempt Success" value={k.reattemptSuccessRatePercent !== null ? `${k.reattemptSuccessRatePercent}%` : "—"} />
        <Stat label="Response Rate" value={k.customerResponseRatePercent !== null ? `${k.customerResponseRatePercent}%` : "—"} />
        <Stat label="Human Takeover" value={k.humanTakeoverRatePercent !== null ? `${k.humanTakeoverRatePercent}%` : "—"} />
        <Stat label="Reminder Resp." value={k.reminderResponseRatePercent !== null ? `${k.reminderResponseRatePercent}%` : "—"} />
        <Stat label="Voice Conversion" value={k.voiceConversionRatePercent !== null ? `${k.voiceConversionRatePercent}%` : "—"} />
      </div>

      {/* Interactive Activity Ribbon (ReactBits) */}
      {configured && recentTrends.length >= 2 && (
        <Card>
          <CardHeader>
            <CardTitle>Interactive Daily NDR Activity Ribbon</CardTitle>
            <CardDescription>
              Scrub across persisted daily volume points to inspect day-over-day movement
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AnalyticsActivityRibbon
              data={recentTrends.map((t) => ({
                label: t.date.slice(5),
                value: t.ndrCount,
              }))}
              label="Daily NDR Volume"
              unit="NDRs"
            />
          </CardContent>
        </Card>
      )}

      {/* Recharts Visualizations */}
      {configured && k.totalNdrShipments > 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Daily NDR Volume vs Verified Rescues</CardTitle>
              <CardDescription>Last 14 active days from persisted events</CardDescription>
            </CardHeader>
            <CardContent>
              <TrendAreaChart
                data={recentTrends.map((t) => ({
                  label: t.date.slice(5),
                  ndrCount: t.ndrCount,
                  rescuedCount: t.rescuedCount,
                }))}
                dataKey="ndrCount"
                secondaryKey="rescuedCount"
                primaryLabel="NDRs"
                secondaryLabel="Rescued"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Estimated RTO Cost Avoided vs AI Cost</CardTitle>
              <CardDescription>Modeled daily INR impact</CardDescription>
            </CardHeader>
            <CardContent>
              <TrendAreaChart
                data={recentTrends.map((t) => ({
                  label: t.date.slice(5),
                  rtoAvoidedInr: t.rtoAvoidedInr,
                  aiCostInr: t.aiCostInr,
                }))}
                dataKey="rtoAvoidedInr"
                secondaryKey="aiCostInr"
                primaryLabel="Est. RTO Avoided"
                secondaryLabel="Est. AI Spend"
                valuePrefix="₹"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recovery Outcome Distribution</CardTitle>
              <CardDescription>Share across verified actions and unresolved rows</CardDescription>
            </CardHeader>
            <CardContent>
              <OutcomeDonutChart
                data={summary.outcomesDistribution.map((o) => ({
                  label: o.label.replaceAll("_", " "),
                  value: o.count,
                }))}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Rescue Rate by Brand</CardTitle>
              <CardDescription>Top brands represented in filtered records</CardDescription>
            </CardHeader>
            <CardContent>
              <MetricBarChart
                data={summary.byBrand.slice(0, 10).map((b) => ({
                  label: b.key,
                  value: b.rescuePercent ?? 0,
                }))}
                name="Rescue %"
                valueSuffix="%"
                horizontal
                colorVar="var(--chart-1)"
                height={250}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Performance by Language</CardTitle>
              <CardDescription>Total volume and recovery comparison</CardDescription>
            </CardHeader>
            <CardContent>
              <MetricBarChart
                data={summary.byLanguage.map((l) => ({
                  label: humanizeLanguage(l.key),
                  value: l.total,
                }))}
                name="Records"
                colorVar="var(--chart-3)"
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Performance by NDR Reason</CardTitle>
              <CardDescription>Volume breakdown across failure reason codes</CardDescription>
            </CardHeader>
            <CardContent>
              <MetricBarChart
                data={summary.byReason.map((r) => ({
                  label: humanizeReasonCode(r.key)
                    .replace("Customer ", "")
                    .replace("Requested", ""),
                  value: r.total,
                }))}
                name="Shipments"
                horizontal
                colorVar="var(--chart-2)"
              />
            </CardContent>
          </Card>
        </div>
      ) : (
        <EmptyState
          title={configured ? "No analytics data matches these filters" : "Analytics unavailable"}
          description={
            configured
              ? "Try resetting filters or importing NDR events / running conversations."
              : "Connect Supabase and run migrations to compute real trends, breakdowns, and cost reports."
          }
        />
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  numericValue,
  prefix,
  accent,
}: {
  label: string;
  value: string;
  numericValue?: number | null;
  prefix?: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3.5 py-2.5">
      <p className="text-[10px] font-medium text-muted-foreground">{label}</p>
      <div
        className={`mt-0.5 text-lg font-semibold tabular-nums ${
          accent ? "text-primary" : "text-foreground"
        }`}
      >
        {numericValue !== undefined && numericValue !== null ? (
          <KpiCounter value={numericValue} prefix={prefix} fontSize={18} />
        ) : (
          value
        )}
      </div>
    </div>
  );
}
