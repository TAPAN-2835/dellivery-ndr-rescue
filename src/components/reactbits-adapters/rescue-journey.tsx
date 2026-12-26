"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import Stepper, { Step } from "@/components/reactbits/Stepper";
import StatusMark, {
  type StatusMarkStatus,
} from "@/components/reactbits/StatusMark";
import AgentRelay, { type RelayAgent } from "@/components/reactbits/AgentRelay";
import { useTheme } from "@/components/theme/theme-provider";
import type { ShipmentEventRow } from "@/lib/types/database";

function mapWritebackToStatusMark(status: string): StatusMarkStatus {
  const s = status.toLowerCase();
  if (s === "verified" || s === "succeeded" || s === "done") return "done";
  if (s === "failed" || s === "error") return "failed";
  if (s === "cancelled" || s === "opted_out") return "cancelled";
  if (s === "pending" || s === "retrying" || s === "in_progress") return "running";
  return "pending";
}

export function WritebackStatusMark({
  status,
  label,
  size = 18,
}: {
  status: string;
  label?: string;
  size?: number;
}) {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";

  return (
    <StatusMark
      status={mapWritebackToStatusMark(status)}
      label={label ?? status}
      size={size}
      fontSize={11}
      color={isDark ? "#A0ADA5" : "#52665D"}
      doneColor={isDark ? "#8BAE9B" : "#1D6348"}
      errorColor={isDark ? "#DE857E" : "#9B3632"}
    />
  );
}

/**
 * Derives the exact 1..4 Rescue Journey step from real persisted shipment events
 * and verified write-backs — NEVER marks "TMS updated" before a verified write-back.
 */
export function computeRescueStage({
  events,
  writebacks,
  tmsStatus,
  optedOut,
}: {
  events: ShipmentEventRow[];
  writebacks: Array<{ status: string }>;
  tmsStatus: string;
  optedOut: boolean;
}): number {
  const hasVerifiedWriteback =
    writebacks.some((w) => w.status === "verified") ||
    events.some((e) =>
      [
        "REATTEMPT_SCHEDULED",
        "ADDRESS_UPDATED",
        "PAYMENT_LINK_SENT",
        "RTO_CONFIRMED",
      ].includes(e.event_type)
    ) ||
    ["REATTEMPT_SCHEDULED", "RTO_CONFIRMED", "DELIVERED"].includes(tmsStatus);

  if (hasVerifiedWriteback) return 4;

  const hasCustomerResolution =
    optedOut ||
    events.some((e) =>
      [
        "PINCODE_VERIFIED",
        "CUSTOMER_OPTED_OUT",
        "OUTREACH_SUPPRESSED_OPT_OUT",
      ].includes(e.event_type)
    );
  if (hasCustomerResolution) return 3;

  const hasContact = events.some((e) =>
    [
      "CONVERSATION_STARTED",
      "REMINDER_SENT",
      "HUMAN_TAKEOVER",
      "HUMAN_REPLY_SENT",
      "VOICE_CALL_INITIATED",
    ].includes(e.event_type)
  );
  if (hasContact) return 2;

  return 1;
}

export function RescueJourneyStepper({
  events,
  writebacks,
  tmsStatus,
  optedOut,
  orientation = "horizontal",
}: {
  events: ShipmentEventRow[];
  writebacks: Array<{ status: string }>;
  tmsStatus: string;
  optedOut: boolean;
  orientation?: "horizontal" | "vertical";
}) {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";
  const activeStep = computeRescueStage({ events, writebacks, tmsStatus, optedOut });

  const hasVerified = activeStep >= 4;
  const hasFailedWb = writebacks.some((w) => w.status === "failed");

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
          Rescue Journey
        </span>
        <WritebackStatusMark
          status={hasVerified ? "verified" : hasFailedWb ? "failed" : activeStep >= 2 ? "running" : "pending"}
          label={
            hasVerified
              ? "TMS Verified"
              : hasFailedWb
                ? "Write-back Failed"
                : activeStep === 3
                  ? "Awaiting Write-back"
                  : activeStep === 2
                    ? "In Outreach"
                    : "Action Required"
          }
          size={16}
        />
      </div>

      <Stepper
        step={activeStep}
        indicator="numbers"
        orientation={orientation}
        transition="fade"
        linear={false}
        disableStepIndicators
        showFooter={false}
        theme={isDark ? "dark" : "light"}
        accentColor={isDark ? "#8BAE9B" : "#193C35"}
      >
        <Step title="NDR Detected" description="Event received from TMS." />
        <Step title="Contacted" description="Language-matched outreach sent." />
        <Step title="Resolved" description="Details collected & validated." />
        <Step
          title="TMS Updated"
          description={
            hasVerified
              ? "Verified via idempotent write-back."
              : "Awaiting verified TMS write-back."
          }
        />
      </Stepper>
    </div>
  );
}

export function OperationsAgentRelay({
  activeStage,
  attentionCount,
  uncontactedCount,
}: {
  activeStage: "tms" | "agent" | "human" | "writeback";
  attentionCount: number;
  uncontactedCount: number;
}) {
  const { theme, mounted } = useTheme();
  const isDark = mounted && theme === "dark";
  const [selected, setSelected] = React.useState<string>(activeStage);

  const agents: RelayAgent[] = React.useMemo(
    () => [
      {
        id: "tms",
        name: "TMS Ingest",
        task: `${uncontactedCount.toLocaleString("en-IN")} open queued`,
        color: isDark ? "#A0ADA5" : "#52665D",
      },
      {
        id: "agent",
        name: "AI Agent",
        task: "EN / HI / Hinglish / TA",
        color: isDark ? "#8BAE9B" : "#193C35",
      },
      {
        id: "human",
        name: "Human Ops",
        task: `${attentionCount.toLocaleString("en-IN")} needing review`,
        color: isDark ? "#D09570" : "#C47A55",
      },
      {
        id: "writeback",
        name: "TMS Verify",
        task: "Idempotent read-back",
        color: isDark ? "#8BAE9B" : "#1D6348",
      },
    ],
    [attentionCount, uncontactedCount, isDark]
  );

  const stageDetails: Record<
    string,
    {
      badge: string;
      title: string;
      metricLabel: string;
      metricValue: string;
      description: string;
      guardrail: string;
      href: string;
      cta: string;
    }
  > = {
    tms: {
      badge: "Stage 01 · Ingestion",
      title: "TMS Event Queue",
      metricLabel: "Uncontacted open NDRs",
      metricValue: uncontactedCount.toLocaleString("en-IN"),
      description:
        "Paginated polling and webhooks ingest open NDR events within the 30 req/min TMS rate limit using retries, jitter, and Retry-After pauses.",
      guardrail: "GET /v1/ndr · exponential backoff on 500/502/503/504",
      href: "/shipments",
      cta: "Open Shipments",
    },
    agent: {
      badge: "Stage 02 · Multilingual NLU",
      title: "Controlled Conversation Agent",
      metricLabel: "Supported scripts",
      metricValue: "4 (EN · HI · Hinglish · TA)",
      description:
        "Gemini extracts structured JSON intent while a deterministic state machine enforces confirmation-before-write, IST date windows, and pincode checks.",
      guardrail: "PII masked before prompts · STOP opt-out immediate",
      href: "/conversations",
      cta: "View Conversations",
    },
    human: {
      badge: "Stage 03 · Operator Control",
      title: "Escalation & Human Takeover",
      metricLabel: "Pending review",
      metricValue: attentionCount.toLocaleString("en-IN"),
      description:
        "Threads flagged by customer request, unanswered reminders, or ambiguity pause automated replies immediately until an operator releases control.",
      guardrail: "AI replies suppressed while control_mode = human",
      href: "/conversations",
      cta: "Open Inbox",
    },
    writeback: {
      badge: "Stage 04 · Verified Sync",
      title: "Idempotent TMS Write-Back",
      metricLabel: "Write verification",
      metricValue: "Read-back enforced",
      description:
        "Every reschedule, address update, prepaid switch, and RTO uses a canonical SHA-256 Idempotency-Key and verifies state after lost responses.",
      guardrail: "No double reschedules · ledger persisted in Supabase",
      href: "/analytics",
      cta: "View Analytics",
    },
  };

  const active = stageDetails[selected] ?? stageDetails.human!;

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-12 xl:items-center">
      <div className="xl:col-span-7 overflow-x-auto pb-6 pt-2 px-1">
        <div className="mx-auto flex justify-center min-w-[420px]">
          <AgentRelay
            agents={agents}
            value={selected}
            onChange={setSelected}
            label="NDR Router"
            width="100%"
            showTasks
            colored
            className="max-w-[540px]"
          />
        </div>
      </div>

      <div className="xl:col-span-5 rounded-xl border border-border bg-surface-elevated p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-1">
            <span className="inline-block text-[10px] font-semibold uppercase tracking-[0.08em] text-accent">
              {active.badge}
            </span>
            <h3 className="text-sm font-semibold text-foreground">
              {active.title}
            </h3>
          </div>
          <span className="rounded-md border border-border bg-surface px-2.5 py-1 font-mono text-[11px] font-semibold tabular-nums text-foreground whitespace-nowrap">
            {active.metricValue}
          </span>
        </div>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {active.description}
        </p>

        <div className="rounded-lg border border-border bg-surface px-3 py-2 font-mono text-[10.5px] text-muted-foreground">
          {active.guardrail}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1">
          <span className="text-[11px] text-subtle-foreground">
            {active.metricLabel} · click any stage node
          </span>
          <Link
            href={active.href}
            className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline whitespace-nowrap"
          >
            {active.cta}
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>
    </div>
  );
}
