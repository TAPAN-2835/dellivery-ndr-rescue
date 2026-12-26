"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  LayoutDashboard,
  RefreshCw,
  Send,
  ShieldCheck,
  Wifi,
  WifiOff,
} from "lucide-react";
import type {
  PublicChatConversation,
  PublicChatMessage,
} from "@/lib/agent/chat-dto";
import { cn, humanizeLanguage, humanizeReasonCode } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/theme/theme-provider";

interface PendingOutbound {
  clientMessageId: string;
  text: string;
  createdAt: string;
  status: "sending" | "failed";
  error?: string;
}

const VERIFIED_INTENTS = new Set([
  "reattempt_verified",
  "address_verified",
  "prepaid_verified",
  "rto_verified",
  "opt_out_confirmed",
]);

function intentLabel(intent: string | null): string | null {
  switch (intent) {
    case "reattempt_verified":
      return "Re-attempt confirmed in TMS";
    case "address_verified":
      return "Address verified & updated";
    case "prepaid_verified":
      return "Switched to prepaid link sent";
    case "rto_verified":
      return "Return (RTO) confirmed";
    case "opt_out_confirmed":
      return "Opted out — no further messages";
    case "close_politely":
      return "Chat closed politely";
    case "confirm_address":
      return "Pincode verified — please confirm";
    case "reject_pincode_format":
      return "Invalid pincode format";
    case "reject_pincode_serviceability":
      return "Pincode not serviceable";
    case "pincode_validation_unavailable":
      return "Serviceability check temporarily unavailable";
    default:
      return null;
  }
}

function formatTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "";
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(dt);
}

export function ChatWindow({
  initialConversation,
}: {
  initialConversation: PublicChatConversation;
}) {
  const [conversation, setConversation] =
    React.useState<PublicChatConversation>(initialConversation);
  const [draft, setDraft] = React.useState("");
  const [pending, setPending] = React.useState<PendingOutbound[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [apiError, setApiError] = React.useState<string | null>(null);
  const [online, setOnline] = React.useState(true);

  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const inFlightRef = React.useRef(false);

  const isClosed =
    conversation.state === "RESOLVED" ||
    conversation.state === "OPTED_OUT" ||
    conversation.state === "CLOSED_ABUSE" ||
    conversation.optedOut;

  React.useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  React.useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation.messages.length, pending.length, submitting]);

  const sendText = React.useCallback(
    async (rawText: string, existingClientId?: string) => {
      const text = rawText.trim();
      if (!text || inFlightRef.current || isClosed) return;

      const clientMessageId =
        existingClientId ??
        `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      inFlightRef.current = true;
      setSubmitting(true);
      setApiError(null);
      if (!existingClientId) {
        setDraft("");
      }

      setPending((prev) => {
        const filtered = prev.filter((p) => p.clientMessageId !== clientMessageId);
        return [
          ...filtered,
          {
            clientMessageId,
            text,
            createdAt: new Date().toISOString(),
            status: "sending",
          },
        ];
      });

      try {
        const res = await fetch(
          `/api/chat/conversations/${encodeURIComponent(conversation.id)}/messages`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, clientMessageId }),
          }
        );

        const data = (await res.json().catch(() => ({}))) as {
          conversation?: PublicChatConversation;
          error?: string;
        };

        if (!res.ok || !data.conversation) {
          throw new Error(data.error || `Request failed (${res.status})`);
        }

        setConversation(data.conversation);
        setPending((prev) =>
          prev.filter((p) => p.clientMessageId !== clientMessageId)
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to send message. Please retry.";
        setApiError(msg);
        setPending((prev) =>
          prev.map((p) =>
            p.clientMessageId === clientMessageId
              ? { ...p, status: "failed", error: msg }
              : p
          )
        );
      } finally {
        inFlightRef.current = false;
        setSubmitting(false);
        inputRef.current?.focus();
      }
    },
    [conversation.id, isClosed]
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendText(draft);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void sendText(draft);
    }
  };

  const completionBanner = getCompletionCopy(conversation);

  return (
    <div className="flex h-dvh flex-col bg-background sm:items-center sm:justify-center sm:p-5">
      <div className="flex h-full w-full flex-col overflow-hidden bg-surface sm:h-[min(820px,94dvh)] sm:max-w-lg sm:rounded-2xl sm:border sm:border-border sm:shadow-lg">
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-primary px-4 py-3 text-primary-foreground">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href="/chat"
              className="rounded-md p-1 opacity-80 hover:bg-white/10 hover:opacity-100"
              aria-label="Back to chat lookup"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div className="relative shrink-0">
              <BrandMark size="md" className="border border-white/20 bg-white/10" />
              <span
                className={cn(
                  "absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-primary",
                  !online
                    ? "bg-warning"
                    : isClosed
                      ? "bg-muted-foreground"
                      : "bg-success"
                )}
              />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-semibold">
                  Dellivery Assistant
                </p>
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-accent" />
              </div>
              <p className="truncate text-[11px] opacity-80 font-mono">
                {conversation.brand} · {conversation.awb}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 rounded-md border border-white/20 bg-white/10 px-2 py-1 text-[10px] font-medium hover:bg-white/20 transition-colors"
              title="Back to Operations Dashboard"
              aria-label="Back to Operations Dashboard"
            >
              <LayoutDashboard className="h-3 w-3" />
              <span className="hidden sm:inline">Dashboard</span>
            </Link>
            <span className="hidden rounded-full bg-white/15 px-2 py-0.5 text-[10px] font-medium md:inline-flex">
              {humanizeLanguage(conversation.language)}
            </span>
            <ThemeToggle className="h-7 w-7 border-white/20 bg-white/10 text-primary-foreground hover:bg-white/20" />
            <span title={online ? "Connected" : "Offline"}>
              {online ? (
                <Wifi className="h-3.5 w-3.5 opacity-90" />
              ) : (
                <WifiOff className="h-3.5 w-3.5 text-warning" />
              )}
            </span>
          </div>
        </header>

        {/* Order context strip */}
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-2 text-[11px] text-muted-foreground">
          <span className="truncate">
            <strong className="font-semibold text-foreground">
              {humanizeReasonCode(conversation.reasonCode)}
            </strong>{" "}
            · {conversation.itemSummary}
          </span>
          {conversation.controlMode === "human" && (
            <Badge variant="warning">Agent Assigned</Badge>
          )}
        </div>

        {/* Message List */}
        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-chat-canvas">
          <div className="flex justify-center pb-1">
            <span className="rounded-full border border-border bg-surface px-3 py-1 text-[10px] text-muted-foreground">
              Verified delivery support · Reply STOP to opt out
            </span>
          </div>

          {conversation.messages.map((msg) => (
            <MessageBubble key={msg.id} message={msg} />
          ))}

          {pending.map((p) => (
            <div key={p.clientMessageId} className="flex flex-col items-end gap-1">
              <div
                className={cn(
                  "max-w-[82%] rounded-2xl rounded-tr-sm px-3.5 py-2 text-sm shadow-xs",
                  p.status === "failed"
                    ? "bg-danger-soft text-danger border border-danger-border"
                    : "bg-primary text-primary-foreground"
                )}
              >
                <p className="whitespace-pre-wrap break-words leading-relaxed">
                  {p.text}
                </p>
                <div className="mt-1 flex items-center justify-end gap-1 text-[10px] opacity-80">
                  <span className="tabular-nums">{formatTime(p.createdAt)}</span>
                  {p.status === "sending" ? (
                    <Clock className="h-3 w-3" />
                  ) : (
                    <AlertCircle className="h-3 w-3" />
                  )}
                </div>
              </div>
              {p.status === "failed" && (
                <button
                  type="button"
                  onClick={() => void sendText(p.text, p.clientMessageId)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-danger hover:underline"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry sending
                </button>
              )}
            </div>
          ))}

          {submitting && (
            <div className="flex justify-start">
              <div className="inline-flex items-center gap-1.5 rounded-2xl rounded-tl-sm border border-border bg-surface px-4 py-3 shadow-xs">
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-subtle-foreground [animation-delay:0ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-subtle-foreground [animation-delay:150ms]" />
                <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-subtle-foreground [animation-delay:300ms]" />
                <span className="sr-only">Assistant is typing</span>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>

        {/* API Error Banner */}
        {apiError && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger">
            <span className="truncate">{apiError}</span>
            <button
              type="button"
              onClick={() => setApiError(null)}
              className="text-[11px] font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Completion Banner OR Composer */}
        {completionBanner ? (
          <div className="shrink-0 border-t border-border bg-surface px-4 py-3">
            <div
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs",
                completionBanner.tone === "success"
                  ? "border-success-border bg-success-soft text-success"
                  : completionBanner.tone === "warning"
                    ? "border-warning-border bg-warning-soft text-warning"
                    : "border-border bg-surface-elevated text-muted-foreground"
              )}
            >
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="min-w-0">
                <p className="font-semibold text-foreground">{completionBanner.title}</p>
                <p className="mt-0.5 text-[11px] opacity-90">
                  {completionBanner.description}
                </p>
              </div>
            </div>
          </div>
        ) : (
          <form
            onSubmit={handleSubmit}
            className="flex shrink-0 items-end gap-2 border-t border-border bg-surface px-3 py-2.5"
          >
            <textarea
              ref={inputRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={submitting || !online}
              placeholder="Type a message (English, Hindi, Hinglish, Tamil)..."
              className="max-h-28 min-h-[40px] flex-1 resize-none rounded-xl border border-input bg-surface-elevated px-3.5 py-2.5 text-sm text-foreground placeholder:text-subtle-foreground focus:border-primary focus:bg-surface focus:outline-none focus:ring-2 focus:ring-ring/20 disabled:opacity-60"
            />
            <Button
              type="submit"
              size="icon"
              disabled={submitting || !draft.trim() || !online}
              className="h-10 w-10 shrink-0 rounded-xl"
              aria-label="Send message"
            >
              <Send className="h-4 w-4" />
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

function MessageBubble({ message }: { message: PublicChatMessage }) {
  const isCustomer = message.sender === "customer";
  const badgeLabel = intentLabel(message.intent);
  const isVerifiedAction = message.intent
    ? VERIFIED_INTENTS.has(message.intent)
    : false;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className={cn(
        "flex flex-col gap-1",
        isCustomer ? "items-end" : "items-start"
      )}
    >
      {badgeLabel && !isCustomer && (
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
            isVerifiedAction
              ? "border-success-border bg-success-soft text-success"
              : "border-border bg-surface text-muted-foreground"
          )}
        >
          <CheckCircle2 className="h-3 w-3" />
          {badgeLabel}
        </span>
      )}

      <div
        className={cn(
          "max-w-[85%] rounded-2xl px-3.5 py-2 text-sm shadow-[0_1px_1px_rgba(25,60,53,0.06)]",
          isCustomer
            ? "rounded-tr-sm bg-primary text-primary-foreground"
            : "rounded-tl-sm border border-border bg-surface text-foreground"
        )}
      >
        {message.sender === "human" && (
          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-wide text-accent">
            Support Specialist
          </p>
        )}
        <p className="whitespace-pre-wrap break-words leading-relaxed">
          {message.text}
        </p>
        <div
          className={cn(
            "mt-1 flex items-center justify-end gap-1 text-[10px] tabular-nums",
            isCustomer ? "opacity-80" : "text-subtle-foreground"
          )}
        >
          <span>{formatTime(message.createdAt)}</span>
          {isCustomer &&
            (isVerifiedAction ? (
              <CheckCheck className="h-3.5 w-3.5 text-accent" />
            ) : (
              <Check className="h-3 w-3" />
            ))}
        </div>
      </div>
    </motion.div>
  );
}

function getCompletionCopy(conv: PublicChatConversation): {
  tone: "success" | "warning" | "neutral";
  title: string;
  description: string;
} | null {
  if (conv.state === "OPTED_OUT" || conv.optedOut) {
    return {
      tone: "neutral",
      title: "You have opted out",
      description:
        "No further automated messages will be sent for this delivery.",
    };
  }
  if (conv.state === "CLOSED_ABUSE") {
    return {
      tone: "neutral",
      title: "Conversation closed",
      description:
        "No changes were made to your order. Reach out to Dellivery Support if you need further help.",
    };
  }
  if (conv.state === "RESOLVED") {
    const descMap: Record<string, string> = {
      reattempt: "Your new delivery attempt has been confirmed in our system.",
      address_update: "Your updated delivery address has been saved in our system.",
      prepaid: "Your order has been switched to prepaid and a payment link was shared.",
      rto: "Your return-to-origin (RTO) request has been confirmed.",
    };
    return {
      tone: "success",
      title: "Delivery update confirmed",
      description:
        descMap[conv.outcome ?? ""] ??
        "Your request has been verified and recorded.",
    };
  }
  if (conv.state === "ESCALATED_OPS") {
    return {
      tone: "warning",
      title: "Transferred to Dellivery ops desk",
      description:
        "A support specialist will follow up with you shortly to complete this request.",
    };
  }
  return null;
}
