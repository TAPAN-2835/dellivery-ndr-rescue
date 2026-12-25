"use client";

import * as React from "react";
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
  const [selected, setSelected] = React.useState<string>(activeStage);

  const agents: RelayAgent[] = React.useMemo(
    () => [
      {
        id: "tms",
        name: "TMS Ingest",
        task: `${uncontactedCount} open queued`,
        color: "#52665D",
      },
      {
        id: "agent",
        name: "AI Agent",
        task: "EN / HI / Hinglish / TA",
        color: "#193C35",
      },
      {
        id: "human",
        name: "Human Ops",
        task: `${attentionCount} needing review`,
        color: "#C47A55",
      },
      {
        id: "writeback",
        name: "TMS Verify",
        task: "Idempotent read-back",
        color: "#1D6348",
      },
    ],
    [attentionCount, uncontactedCount]
  );

  return (
    <div className="w-full overflow-x-auto py-1">
      <AgentRelay
        agents={agents}
        value={selected}
        onChange={setSelected}
        label="NDR Orchestration Relay"
        showTasks
        colored
      />
    </div>
  );
}
