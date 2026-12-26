import Link from "next/link";
import { PhoneCall, ShieldCheck } from "lucide-react";
import { createSupabaseAdminClient } from "@/lib/db/admin";
import { getVoiceCallMetrics, listVoiceCallJobs } from "@/lib/db/voice-queries";
import { getIntegrationStatus } from "@/lib/env";
import { formatDateTimeIst, humanizeLanguage } from "@/lib/utils";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/primitives";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import { VoiceSignalOrb } from "@/components/reactbits-adapters/voice-orb";
import {
  VoiceTriggerPanel,
  type VoiceCandidateConversation,
} from "@/components/ops/voice-trigger-panel";

export const dynamic = "force-dynamic";

export default async function VoiceCallsPage() {
  const [metricsRes, jobsRes] = await Promise.all([
    getVoiceCallMetrics(),
    listVoiceCallJobs(50),
  ]);
  const twilioReady = getIntegrationStatus().twilioConfigured;
  const configured = metricsRes.configured;
  const vm = metricsRes.data;
  const jobs = jobsRes.data;

  // Fetch real open conversations so operators can trigger eligible voice fallback directly from UI
  let candidates: VoiceCandidateConversation[] = [];
  const supabase = createSupabaseAdminClient();
  if (supabase) {
    const calledAwbs = new Set(jobs.map((j) => j.awb));
    const { data: convs } = await supabase
      .from("conversations")
      .select("id,awb,language,state,reminder_count,outcome")
      .in("state", ["REMINDER_SENT", "ESCALATED_OPS", "AWAITING_CUSTOMER", "INITIAL"])
      .order("updated_at", { ascending: false })
      .limit(10);

    const rows = convs ?? [];
    const awbs = Array.from(new Set(rows.map((r) => r.awb as string)));
    const shipMap = new Map<string, { brand_name: string; opted_out: boolean }>();
    if (awbs.length > 0) {
      const { data: ships } = await supabase
        .from("shipments")
        .select("awb,brand_name,opted_out")
        .in("awb", awbs);
      for (const s of ships ?? []) {
        shipMap.set(s.awb as string, {
          brand_name: s.brand_name as string,
          opted_out: Boolean(s.opted_out),
        });
      }
    }

    candidates = rows.map((r) => {
      const s = shipMap.get(r.awb as string);
      return {
        id: r.id as string,
        awb: r.awb as string,
        brandName: s?.brand_name ?? "—",
        language: (r.language ?? "en") as string,
        state: r.state as string,
        reminderCount: Number(r.reminder_count ?? 0),
        optedOut: Boolean(s?.opted_out),
        hasExistingCall: calledAwbs.has(r.awb as string),
      };
    });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Fallback Recovery Channel
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
            Voice Calls
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Automated outbound voice fallback for non-responsive shipments after 1 reminder (09:00–20:00 IST, STOP excluded).
          </p>
        </div>
        <Badge variant={twilioReady ? "success" : "warning"}>
          {twilioReady ? "Twilio Configured" : "Twilio Credentials Pending"}
        </Badge>
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {(metricsRes.error || jobsRes.error) && (
        <ErrorBanner message={metricsRes.error ?? jobsRes.error ?? ""} />
      )}

      {!twilioReady && (
        <Card className="border-warning-border bg-warning-soft/50 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            <div>
              <p className="font-semibold text-foreground">
                Live outbound calling is not configured yet
              </p>
              <p className="text-muted-foreground mt-0.5">
                Set <code className="font-mono">TWILIO_ACCOUNT_SID</code>,{" "}
                <code className="font-mono">TWILIO_AUTH_TOKEN</code>, and{" "}
                <code className="font-mono">TWILIO_PHONE_NUMBER</code> in{" "}
                <code className="font-mono">.env.local</code> to place live calls.
                No calls are simulated.
              </p>
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0">
            <Link href="/settings">View Env Status</Link>
          </Button>
        </Card>
      )}

      <Card className="p-5 flex flex-col sm:flex-row items-center gap-6">
        <VoiceSignalOrb
          twilioConfigured={twilioReady}
          activeCallsCount={Math.max(
            0,
            vm.initiated - vm.completed - vm.failed - vm.noAnswer - vm.busy
          )}
        />
        <div className="flex-1 w-full grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          <Metric label="Initiated" value={configured ? String(vm.initiated) : "—"} />
          <Metric label="Answered" value={configured ? String(vm.answered) : "—"} />
          <Metric label="Completed" value={configured ? String(vm.completed) : "—"} />
          <Metric label="No Answer" value={configured ? String(vm.noAnswer) : "—"} />
          <Metric label="Busy" value={configured ? String(vm.busy) : "—"} />
          <Metric label="Failed" value={configured ? String(vm.failed) : "—"} />
          <Metric
            label="Conversion"
            value={vm.conversionRatePercent !== null ? `${vm.conversionRatePercent}%` : "—"}
          />
        </div>
      </Card>

      {/* Outbound Voice Trigger Queue */}
      <Card>
        <CardHeader>
          <CardTitle>Trigger Outbound Fallback</CardTitle>
          <CardDescription>
            Real open conversations — server enforces STOP opt-out, 1-reminder cap, brand voice flag, and 09:00–20:00 IST calling hours before dialing via Twilio.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <VoiceTriggerPanel
            candidates={candidates}
            twilioConfigured={twilioReady}
          />
        </CardContent>
      </Card>

      {configured && jobs.length > 0 ? (
        <Card className="overflow-hidden">
          <CardHeader>
            <CardTitle>Voice Call Job Ledger</CardTitle>
            <CardDescription>
              Persistent outbound jobs with idempotency, retry limits, and callback verification.
            </CardDescription>
          </CardHeader>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>AWB</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Language</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Captured Intent</TableHead>
                <TableHead>Details</TableHead>
                <TableHead>Updated (IST)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.map((job) => (
                <TableRow key={job.id}>
                  <TableCell>
                    <Link
                      href={`/shipments/${encodeURIComponent(job.awb)}`}
                      className="font-mono text-xs font-semibold text-primary hover:underline"
                    >
                      {job.awb}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        job.status === "completed" || job.status === "answered"
                          ? "success"
                          : job.status === "failed"
                            ? "danger"
                            : "warning"
                      }
                      className="capitalize"
                    >
                      {job.status.replaceAll("_", " ")}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground">
                    {humanizeLanguage(job.language)}
                  </TableCell>
                  <TableCell className="text-xs tabular-nums">
                    {job.attempts}
                  </TableCell>
                  <TableCell className="text-xs text-foreground/85 capitalize">
                    {job.customerIntent?.replaceAll("_", " ") ?? "—"}
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate text-[11px] text-danger">
                    {job.lastError ?? "—"}
                  </TableCell>
                  <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                    {formatDateTimeIst(job.updatedAt)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Card>
      ) : (
        <EmptyState
          icon={<PhoneCall className="h-5 w-5" />}
          title="No voice fallback calls logged yet"
          description="Eligible non-responsive shipments that exhaust their single chat reminder can be queued from the trigger panel above or POST /api/voice/trigger."
        />
      )}
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <Card className="px-3.5 py-3">
      <p className="text-[10px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">
        {value}
      </p>
    </Card>
  );
}
