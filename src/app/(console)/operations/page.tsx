import Link from "next/link";
import { CheckCircle2, MessageSquare, ShieldAlert } from "lucide-react";
import { listAttentionItems, listOpsShipments } from "@/lib/db/ops-queries";
import { formatDateTimeIst, humanizeLanguage, humanizeReasonCode } from "@/lib/utils";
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
import { StartChatButton } from "@/components/ops/start-chat-button";
import { SyncTmsButton } from "@/components/ops/sync-tms-button";
import { OperationsAgentRelay } from "@/components/reactbits-adapters/rescue-journey";

export const dynamic = "force-dynamic";

export default async function RescueOperationsPage() {
  const [attentionRes, uncontactedRes] = await Promise.all([
    listAttentionItems(30),
    listOpsShipments({
      page: 1,
      pageSize: 15,
      contactStatus: "uncontacted",
      status: "NDR",
    }),
  ]);

  const configured = attentionRes.configured && uncontactedRes.configured;
  const error = attentionRes.error || uncontactedRes.error;
  const attention = attentionRes.data;
  const pendingOutreach = uncontactedRes.data.rows;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
            Active Workflows
          </p>
          <h2 className="mt-0.5 text-xl font-semibold tracking-tight text-foreground">
            Rescue Operations
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Escalated threads requiring human takeover and open NDRs awaiting first outreach.
          </p>
        </div>
        <SyncTmsButton disabled={!configured} />
      </div>

      {!configured && <SetupRequiredBanner missing="database" />}
      {error && <ErrorBanner message={error} />}

      {/* ReactBits AgentRelay — Live orchestration handoff view */}
      <Card className="p-5">
        <OperationsAgentRelay
          activeStage={
            attention.length > 0
              ? "human"
              : pendingOutreach.length > 0
                ? "tms"
                : "writeback"
          }
          attentionCount={attention.length}
          uncontactedCount={uncontactedRes.data.total}
        />
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2 lg:items-start">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-accent" />
                <CardTitle>Escalation &amp; Human Control</CardTitle>
              </div>
              <Badge variant={attention.length > 0 ? "warning" : "success"}>
                {attention.length} open
              </Badge>
            </div>
            <CardDescription>
              Conversations paused for operator reply or escalated after unanswered reminder.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {attention.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5 w-5 text-success" />}
                title="Attention queue is clear"
                description="No shipments are currently escalated or locked in human takeover."
              />
            ) : (
              <div className="divide-y divide-border/70">
                {attention.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-foreground">
                          {item.awb}
                        </span>
                        <Badge variant="warning">
                          {item.controlMode === "human" ? "Human" : "Escalated"}
                        </Badge>
                      </div>
                      <p className="mt-0.5 truncate text-muted-foreground">
                        {item.brandName} · {humanizeReasonCode(item.reasonCode)} ·{" "}
                        {humanizeLanguage(item.language)}
                      </p>
                      <p className="text-[10px] text-subtle-foreground tabular-nums">
                        {formatDateTimeIst(item.updatedAt)}
                      </p>
                    </div>
                    <Button asChild size="sm" variant="outline" className="shrink-0">
                      <Link href={`/conversations?id=${encodeURIComponent(item.id)}`}>
                        <MessageSquare className="h-3.5 w-3.5" />
                        Open
                      </Link>
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle>Open NDRs Ready for Outreach</CardTitle>
              <Badge variant="secondary" className="tabular-nums">
                {uncontactedRes.data.total.toLocaleString("en-IN")} total
              </Badge>
            </div>
            <CardDescription>
              Next 15 uncontacted open NDR shipments from the live queue.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {pendingOutreach.length === 0 ? (
              <p className="text-xs text-muted-foreground py-6 text-center">
                No uncontacted open NDRs found.
              </p>
            ) : (
              <div className="divide-y divide-border/70">
                {pendingOutreach.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 text-xs"
                  >
                    <div className="min-w-0">
                      <Link
                        href={`/shipments/${encodeURIComponent(s.awb)}`}
                        className="font-mono font-semibold text-primary hover:underline"
                      >
                        {s.awb}
                      </Link>
                      <p className="truncate text-muted-foreground">
                        {s.brand_name} · {humanizeReasonCode(s.reason_code)} · {s.address_city}
                      </p>
                    </div>
                    <StartChatButton awb={s.awb} optedOut={s.opted_out} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
