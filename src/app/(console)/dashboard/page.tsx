import Link from "next/link";
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Clock,
  MessageSquare,
  Package,
  PhoneCall,
  RotateCcw,
  ShieldAlert,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  getRecentOperationalActivity,
  getShellMeta,
  listAttentionItems,
} from "@/lib/db/ops-queries";
import { getAdvancedAnalytics } from "@/lib/db/analytics-queries";
import { getVoiceCallMetrics } from "@/lib/db/voice-queries";
import { getIntegrationStatus } from "@/lib/env";
import { humanizeLanguage, humanizeReasonCode } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import { SyncTmsButton } from "@/components/ops/sync-tms-button";
import {
  MotionStagger,
  MotionStaggerItem,
} from "@/components/motion/motion-primitives";
import {
  MetricBarChart,
  OutcomeDonutChart,
  TrendAreaChart,
} from "@/components/charts/theme-charts";
import {
  KpiCounter,
  RecentActivityAnimatedList,
  SubtleGlareCard,
} from "@/components/reactbits-adapters/dashboard-widgets";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  // Single consolidated analytics scan instead of duplicate full-table fetches
  const [analyticsRes, voiceRes, activityRes, attentionRes, shellMeta] =
    await Promise.all([
      getAdvancedAnalytics({}),
      getVoiceCallMetrics(),
      getRecentOperationalActivity(8),
      listAttentionItems(6),
      getShellMeta(),
    ]);

  const { configured, error } = analyticsRes;
  const analytics = analyticsRes.data.summary;
  const k = analytics.kpis;
  const vm = voiceRes.data;
  const twilioReady = getIntegrationStatus().twilioConfigured;
  const activity = activityRes.data;
  const attention = attentionRes.data;

  const dailyTrendData = analytics.trends.slice(-14).map((t) => ({
    label: t.date.slice(5),
    rescued: t.rescuedCount,
    ndrs: t.ndrCount,
  }));

  const outcomeDonutData = analytics.outcomesDistribution.map((o) => ({
    label: o.label.replaceAll("_", " "),
    value: o.count,
  }));

  const reasonChartData = analytics.byReason.map((r) => ({
    label: humanizeReasonCode(r.key)
      .replace("Customer ", "")
      .replace("Requested", ""),
    value: r.total,
  }));

  const languageChartData = analytics.byLanguage.map((l) => ({
    label: humanizeLanguage(l.key),
    value: l.total,
  }));

  const resolvedCount = k.rescuedShipments + k.confirmedRtoShipments;
  const optedOutEntry = analytics.outcomesDistribution.find(
    (o) => o.label === "opt_out"
  );
  const optedOutCount = optedOutEntry?.count ?? 0;

  return (
    <div className="space-y-6">
      {/* Page Heading */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Operations Command Center
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
            Overview
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Live metrics computed strictly from persisted shipments, conversations,
            and verified TMS write-backs.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SyncTmsButton disabled={!configured} />
          <Button asChild size="sm">
            <Link href="/shipments">
              Manage Shipments
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {error && <ErrorBanner message={error} />}

      {/* Row 1: Primary Executive KPIs (ReactBits Counter + GlareHover) */}
      <MotionStagger className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MotionStaggerItem>
          <HeroKpiCard
            label="Total NDR Shipments"
            numericValue={configured ? k.totalNdrShipments : null}
            subtitle={
              configured
                ? `${k.unresolvedShipments.toLocaleString("en-IN")} currently unresolved`
                : "Connect Supabase to load"
            }
            icon={<Package className="h-4 w-4" />}
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <HeroKpiCard
            label="Successfully Rescued"
            numericValue={configured ? k.rescuedShipments : null}
            subtitle="Verified TMS write-backs only"
            icon={<CheckCircle2 className="h-4 w-4" />}
            tone="success"
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <HeroKpiCard
            label="Rescue Percentage"
            numericValue={k.rescuePercent}
            suffix="%"
            decimals={1}
            subtitle="Target: > 70% re-attempt success"
            icon={<TrendingUp className="h-4 w-4" />}
            tone="primary"
          />
        </MotionStaggerItem>
        <MotionStaggerItem>
          <SubtleGlareCard>
            <HeroKpiCard
              label="Est. RTO Cost Avoided"
              numericValue={configured ? analytics.financials.estimatedRtoCostAvoidedInr : null}
              prefix="₹"
              subtitle={`Assumed ₹${analytics.filters.estimatedRtoCostInr}/RTO (brief: ₹150–₹200)`}
              icon={<Wallet className="h-4 w-4" />}
              tone="accent"
              borderless
            />
          </SubtleGlareCard>
        </MotionStaggerItem>
      </MotionStagger>

      {/* Row 2: Operational SLA Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <CompactMetric
          label="Customers Contacted"
          value={configured ? k.contactedCustomers.toLocaleString("en-IN") : "—"}
          meta={`${configured ? resolvedCount : "—"} resolved`}
          icon={<MessageSquare className="h-3.5 w-3.5 text-primary" />}
        />
        <CompactMetric
          label="Avg Time to Resolve"
          value={
            k.avgResolutionMinutes !== null
              ? `${k.avgResolutionMinutes} min`
              : "—"
          }
          meta="Target < 120 min median"
          icon={<Clock className="h-3.5 w-3.5 text-muted-foreground" />}
        />
        <CompactMetric
          label="Human Attention"
          value={configured ? shellMeta.pendingInterventions.toLocaleString("en-IN") : "—"}
          meta={shellMeta.pendingInterventions > 0 ? "Action required" : "Queue clear"}
          icon={
            <ShieldAlert
              className={`h-3.5 w-3.5 ${
                shellMeta.pendingInterventions > 0 ? "text-accent" : "text-muted-foreground"
              }`}
            />
          }
        />
        <CompactMetric
          label="Confirmed RTO"
          value={configured ? k.confirmedRtoShipments.toLocaleString("en-IN") : "—"}
          meta={`${configured ? optedOutCount : "—"} STOP opt-outs`}
          icon={<RotateCcw className="h-3.5 w-3.5 text-danger" />}
        />
      </div>

      {/* Primary Charts */}
      {configured && k.totalNdrShipments > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>Daily NDR &amp; Rescue Trend</CardTitle>
                  <CardDescription>
                    Incoming NDR volume vs verified recoveries (last 14 active days)
                  </CardDescription>
                </div>
                <Badge variant="outline" className="font-mono text-[10px]">
                  Verified
                </Badge>
              </CardHeader>
              <CardContent>
                <TrendAreaChart
                  data={dailyTrendData}
                  dataKey="ndrs"
                  secondaryKey="rescued"
                  primaryLabel="NDR Volume"
                  secondaryLabel="Rescued"
                  height={240}
                />
              </CardContent>
            </Card>

            <Card className="lg:col-span-5">
              <CardHeader>
                <CardTitle>Shipment Outcome Breakdown</CardTitle>
                <CardDescription>
                  Distribution across verified rescue, RTO, and open outcomes
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-2">
                <OutcomeDonutChart data={outcomeDonutData} height={220} />
              </CardContent>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle>Failure Reason Distribution</CardTitle>
                <CardDescription>
                  Primary NDR reason codes reported by Dellivery TMS
                </CardDescription>
              </CardHeader>
              <CardContent>
                <MetricBarChart
                  data={reasonChartData}
                  name="Shipments"
                  horizontal
                  colorVar="var(--chart-1)"
                  height={220}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>Language Distribution</CardTitle>
                <CardDescription>
                  Detected or preferred customer language across conversations
                </CardDescription>
              </CardHeader>
              <CardContent>
                <MetricBarChart
                  data={languageChartData}
                  name="Records"
                  colorVar="var(--chart-3)"
                  height={220}
                />
              </CardContent>
            </Card>
          </div>

          {/* Operational Feed & Attention Queue */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-7">
              <CardHeader className="flex flex-row items-center justify-between">
                <div>
                  <CardTitle>Recent Operational Activity</CardTitle>
                  <CardDescription>
                    Latest persisted events across shipments and agents
                  </CardDescription>
                </div>
                <Button asChild variant="ghost" size="sm" className="text-xs">
                  <Link href="/shipments">View queue</Link>
                </Button>
              </CardHeader>
              <CardContent>
                <RecentActivityAnimatedList events={activity} />
              </CardContent>
            </Card>

            <div className="space-y-4 lg:col-span-5">
              <Card>
                <CardHeader className="flex flex-row items-center justify-between">
                  <div>
                    <CardTitle>Requiring Human Attention</CardTitle>
                    <CardDescription>
                      Escalated threads or active operator takeovers
                    </CardDescription>
                  </div>
                  <Button asChild variant="outline" size="sm" className="h-7 text-[11px]">
                    <Link href="/operations">Open Queue</Link>
                  </Button>
                </CardHeader>
                <CardContent>
                  {attention.length === 0 ? (
                    <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                      All clear — zero shipments currently awaiting human intervention.
                    </div>
                  ) : (
                    <div className="divide-y divide-border/60">
                      {attention.map((item) => (
                        <Link
                          key={item.id}
                          href={`/conversations?id=${encodeURIComponent(item.id)}`}
                          className="flex items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0 text-xs hover:opacity-80"
                        >
                          <div className="min-w-0">
                            <p className="font-mono font-semibold text-foreground">
                              {item.awb}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {item.brandName} · {humanizeReasonCode(item.reasonCode)}
                            </p>
                          </div>
                          <Badge variant="warning">
                            {item.controlMode === "human" ? "Human" : "Escalated"}
                          </Badge>
                        </Link>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div className="flex items-center gap-2">
                    <PhoneCall className="h-4 w-4 text-primary" />
                    <CardTitle>Voice Fallback</CardTitle>
                  </div>
                  <Badge variant={twilioReady ? "success" : "warning"}>
                    {twilioReady ? "Twilio Live" : "Unconfigured"}
                  </Badge>
                </CardHeader>
                <CardContent className="grid grid-cols-3 gap-2 pt-1 text-xs">
                  <MiniVoice label="Initiated" value={vm.initiated} />
                  <MiniVoice label="Answered" value={vm.answered} />
                  <MiniVoice
                    label="Conv."
                    value={vm.conversionRatePercent !== null ? `${vm.conversionRatePercent}%` : "—"}
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      ) : (
        <EmptyState
          icon={<Activity className="h-5 w-5" />}
          title={
            configured
              ? "No NDR shipments imported yet"
              : "Awaiting database connection"
          }
          description={
            configured
              ? "Run npm run import:ndr or click Sync TMS to ingest open NDR events into PostgreSQL."
              : "Once Supabase credentials are configured and migrations are applied, live KPIs, charts, and operational queues will appear here."
          }
          action={
            <Button asChild variant="outline" size="sm">
              <Link href="/settings">Open Settings</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}

function HeroKpiCard({
  label,
  numericValue,
  prefix,
  suffix,
  decimals = 0,
  subtitle,
  icon,
  tone = "default",
  borderless = false,
}: {
  label: string;
  numericValue: number | null;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  subtitle: string;
  icon: React.ReactNode;
  tone?: "default" | "primary" | "success" | "accent";
  borderless?: boolean;
}) {
  const iconStyle =
    tone === "success"
      ? "bg-success-soft text-success border-success-border"
      : tone === "primary"
        ? "bg-primary-soft text-primary border-border"
        : tone === "accent"
          ? "bg-accent-soft text-accent border-accent/25"
          : "bg-surface-elevated text-muted-foreground border-border";

  const body = (
    <>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-muted-foreground">{label}</p>
        <span className={`inline-flex h-7 w-7 items-center justify-center rounded-md border ${iconStyle}`}>
          {icon}
        </span>
      </div>
      <div className="mt-3 min-h-[28px] flex items-center text-[26px] font-semibold tracking-tight leading-none tabular-nums text-foreground">
        {numericValue !== null ? (
          <KpiCounter
            value={numericValue}
            prefix={prefix}
            suffix={suffix}
            decimals={decimals}
            fontSize={26}
          />
        ) : (
          <span>—</span>
        )}
      </div>
      <p className="mt-2 text-[11px] text-subtle-foreground">{subtitle}</p>
    </>
  );

  if (borderless) {
    return <div className="p-5">{body}</div>;
  }

  return (
    <Card className="p-5 hover:border-border-strong transition-colors">
      {body}
    </Card>
  );
}

function CompactMetric({
  label,
  value,
  meta,
  icon,
}: {
  label: string;
  value: string;
  meta: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="px-4 py-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-muted-foreground">{label}</span>
        {icon}
      </div>
      <p className="mt-1.5 text-lg font-semibold tabular-nums text-foreground">{value}</p>
      <p className="mt-0.5 text-[10px] text-subtle-foreground">{meta}</p>
    </Card>
  );
}

function MiniVoice({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-md border border-border bg-surface-elevated px-2.5 py-2">
      <p className="text-[10px] text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">{value}</p>
    </div>
  );
}
