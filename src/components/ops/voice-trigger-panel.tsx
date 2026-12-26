"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, PhoneOutgoing } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { humanizeLanguage } from "@/lib/utils";

export interface VoiceCandidateConversation {
  id: string;
  awb: string;
  brandName: string;
  language: string;
  state: string;
  reminderCount: number;
  optedOut: boolean;
  hasExistingCall: boolean;
}

export function VoiceTriggerPanel({
  candidates,
  twilioConfigured,
}: {
  candidates: VoiceCandidateConversation[];
  twilioConfigured: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [busyId, setBusyId] = React.useState<string | null>(null);

  const handleTrigger = async (conversationId: string, awb: string) => {
    setBusyId(conversationId);
    try {
      const res = await fetch("/api/voice/trigger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        providerCallSid?: string;
        status?: string;
        error?: string;
        reason?: string;
      };
      if (!res.ok) {
        toast.push({
          title: `Call blocked for ${awb}`,
          description: data.error ?? `Request failed (${res.status})`,
          tone: "error",
        });
        return;
      }
      toast.push({
        title: "Outbound call initiated",
        description: `Twilio SID: ${data.providerCallSid ?? "queued"}`,
        tone: "success",
      });
      router.refresh();
    } catch (err) {
      toast.push({
        title: "Network error",
        description: err instanceof Error ? err.message : "Could not trigger call",
        tone: "error",
      });
    } finally {
      setBusyId(null);
    }
  };

  if (candidates.length === 0) {
    return (
      <p className="text-xs text-muted-foreground py-3">
        No open conversations found yet. Start a customer chat from NDR Shipments first.
      </p>
    );
  }

  return (
    <div className="divide-y divide-border/70">
      {candidates.map((c) => {
        const isNonResponsive =
          c.state === "REMINDER_SENT" || c.state === "ESCALATED_OPS";
        const eligible =
          !c.optedOut &&
          !c.hasExistingCall &&
          c.reminderCount >= 1 &&
          isNonResponsive;
        const statusLabel = c.optedOut
          ? "STOP opted out"
          : c.hasExistingCall
            ? "Already called"
            : c.reminderCount < 1
              ? "Needs 1 reminder first"
              : !isNonResponsive
                ? "Awaiting non-response"
                : "Eligible";

        return (
          <div
            key={c.id}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-2.5 first:pt-0 last:pb-0 text-xs"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-semibold text-foreground">
                  {c.awb}
                </span>
                <Badge variant={eligible ? "success" : "secondary"} className="text-[10px] py-0 px-1.5">
                  {statusLabel}
                </Badge>
              </div>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {c.brandName} · {humanizeLanguage(c.language)} · Reminders: {c.reminderCount}/1 · {c.state}
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant={eligible ? "default" : "outline"}
              disabled={!twilioConfigured || busyId === c.id}
              onClick={() => void handleTrigger(c.id, c.awb)}
              className="h-7 text-[11px] shrink-0"
              title="Server enforces all STOP, reminder, brand, and IST calling-hour guards"
            >
              {busyId === c.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <PhoneOutgoing className="h-3 w-3" />
              )}
              {eligible ? "Place Call" : "Check / Trigger"}
            </Button>
          </div>
        );
      })}
    </div>
  );
}
