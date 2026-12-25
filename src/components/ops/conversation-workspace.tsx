"use client";

import * as React from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Ban,
  Bot,
  ExternalLink,
  Loader2,
  MessageSquareText,
  RefreshCw,
  Search,
  Send,
  UserCheck,
  UserMinus,
} from "lucide-react";
import type {
  OpsConversationDetail,
  OpsInboxItem,
} from "@/lib/types/database";
import {
  cn,
  formatDateTimeIst,
  formatInr,
  humanizeLanguage,
  humanizeReasonCode,
} from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { TimelineView } from "./timeline-view";
import { PincodeStatusCard } from "./pincode-status-card";

type InboxFilter = "all" | "needs_human" | "human" | "resolved" | "opted_out";

export function ConversationWorkspace({
  initialInbox,
  initialSelectedId,
}: {
  initialInbox: OpsInboxItem[];
  initialSelectedId: string | null;
}) {
  const toast = useToast();
  const [inbox, setInbox] = React.useState<OpsInboxItem[]>(initialInbox);
  const [selectedId, setSelectedId] = React.useState<string | null>(
    initialSelectedId ?? initialInbox[0]?.id ?? null
  );
  const [filter, setFilter] = React.useState<InboxFilter>("all");
  const [search, setSearch] = React.useState("");

  const [detail, setDetail] = React.useState<OpsConversationDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = React.useState(false);
  const [detailError, setDetailError] = React.useState<string | null>(null);

  const [actionBusy, setActionBusy] = React.useState(false);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const [replyText, setReplyText] = React.useState("");

  const loadDetail = React.useCallback(async (id: string) => {
    setLoadingDetail(true);
    setDetailError(null);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/ops/conversations/${encodeURIComponent(id)}`,
        { cache: "no-store" }
      );
      const data = (await res.json().catch(() => ({}))) as OpsConversationDetail & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? `Failed to load thread (${res.status})`);
      }
      setDetail(data);
    } catch (err) {
      setDetailError(err instanceof Error ? err.message : "Network error");
      setDetail(null);
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  React.useEffect(() => {
    if (selectedId) {
      void loadDetail(selectedId);
    }
  }, [selectedId, loadDetail]);

  const filteredInbox = React.useMemo(() => {
    return inbox.filter((item) => {
      if (filter === "needs_human" && !item.needsHuman && item.controlMode !== "human") {
        return false;
      }
      if (filter === "human" && item.controlMode !== "human") return false;
      if (filter === "resolved" && item.state !== "RESOLVED") return false;
      if (filter === "opted_out" && !item.optedOut && item.state !== "OPTED_OUT") {
        return false;
      }
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          item.awb.toLowerCase().includes(q) ||
          item.brandName.toLowerCase().includes(q) ||
          item.reasonCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [inbox, filter, search]);

  const handleTakeoverOrRelease = async (mode: "takeover" | "release") => {
    if (!selectedId) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/ops/conversations/${encodeURIComponent(selectedId)}/${mode}`,
        { method: "POST" }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setActionError(data.error ?? `Action failed (${res.status})`);
        return;
      }
      setInbox((prev) =>
        prev.map((item) =>
          item.id === selectedId
            ? {
                ...item,
                controlMode: mode === "takeover" ? "human" : "ai",
                needsHuman: mode === "takeover",
              }
            : item
        )
      );
      toast.push({
        title: mode === "takeover" ? "Human takeover active" : "Released back to AI",
        description:
          mode === "takeover"
            ? "Automated replies are paused for this thread."
            : "AI orchestrator resumed for subsequent messages.",
        tone: "success",
      });
      await loadDetail(selectedId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendOperatorReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || !replyText.trim()) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/ops/conversations/${encodeURIComponent(selectedId)}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: replyText.trim() }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setActionError(data.error ?? `Send failed (${res.status})`);
        return;
      }
      setReplyText("");
      toast.push({ title: "Operator reply sent", tone: "success" });
      await loadDetail(selectedId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Network error");
    } finally {
      setActionBusy(false);
    }
  };

  const isHumanControlled = detail?.conversation.control_mode === "human";
  const isOptedOut =
    Boolean(detail?.shipment.opted_out) ||
    detail?.conversation.state === "OPTED_OUT";

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 xl:h-[calc(100dvh-11.5rem)]">
      {/* Column 1: Inbox */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface xl:col-span-3">
        <div className="space-y-2.5 border-b border-border p-3 bg-surface-elevated">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-subtle-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search AWB or brand..."
              className="h-8 pl-8 text-xs"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            {(
              [
                ["all", "All"],
                ["needs_human", "Attention"],
                ["human", "Human"],
                ["resolved", "Resolved"],
                ["opted_out", "STOP"],
              ] as Array<[InboxFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={cn(
                  "rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  filter === key
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted text-muted-foreground hover:text-foreground"
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border/60 max-h-[320px] xl:max-h-none">
          {filteredInbox.length === 0 ? (
            <p className="p-4 text-xs text-muted-foreground">
              No conversations match this filter.
            </p>
          ) : (
            filteredInbox.map((item) => {
              const active = item.id === selectedId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={cn(
                    "relative w-full p-3.5 text-left transition-colors space-y-1.5",
                    active ? "bg-primary-soft/80" : "hover:bg-surface-elevated"
                  )}
                >
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-0.5 rounded-r bg-primary" />
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-mono text-xs font-semibold text-foreground">
                      {item.awb}
                    </span>
                    <Badge
                      variant={
                        item.optedOut || item.state === "OPTED_OUT"
                          ? "danger"
                          : item.controlMode === "human" || item.needsHuman
                            ? "warning"
                            : item.state === "RESOLVED"
                              ? "success"
                              : "info"
                      }
                      className="text-[10px] py-0 px-1.5"
                    >
                      {item.optedOut
                        ? "STOP"
                        : item.controlMode === "human"
                          ? "Human"
                          : item.state}
                    </Badge>
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {item.brandName} · {humanizeReasonCode(item.reasonCode)}
                  </p>
                  {item.lastMessagePreview && (
                    <p className="truncate text-[11px] text-subtle-foreground">
                      {item.lastMessagePreview}
                    </p>
                  )}
                  <div className="flex items-center justify-between text-[10px] text-subtle-foreground">
                    <span>{humanizeLanguage(item.language)}</span>
                    <span className="tabular-nums">
                      {formatDateTimeIst(item.lastMessageAt ?? item.updatedAt)}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Column 2: Active Conversation */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface xl:col-span-5 min-h-[480px]">
        {loadingDetail ? (
          <div className="flex flex-1 items-center justify-center p-10 text-xs text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading conversation...
          </div>
        ) : detailError ? (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center space-y-3">
            <AlertCircle className="h-6 w-6 text-danger" />
            <p className="text-xs text-danger">{detailError}</p>
            <div className="flex items-center gap-2">
              {detailError.toLowerCase().includes("auth") && (
                <Button asChild size="sm">
                  <Link href="/login">Sign in</Link>
                </Button>
              )}
              {selectedId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void loadDetail(selectedId)}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Retry
                </Button>
              )}
            </div>
          </div>
        ) : !detail ? (
          <div className="flex flex-1 flex-col items-center justify-center p-10 text-center space-y-1.5">
            <MessageSquareText className="h-6 w-6 text-subtle-foreground" />
            <p className="text-sm font-semibold text-foreground">
              Select a conversation
            </p>
            <p className="text-xs text-muted-foreground">
              Inspect messages, take over from AI, and reply as an operator.
            </p>
          </div>
        ) : (
          <>
            {/* Thread Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-surface-elevated px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-mono text-sm font-semibold text-foreground">
                    {detail.shipment.awb}
                  </p>
                  <Badge variant={isHumanControlled ? "warning" : "info"}>
                    {isHumanControlled ? (
                      <>
                        <UserCheck className="h-3 w-3" />
                        Human Control
                      </>
                    ) : (
                      <>
                        <Bot className="h-3 w-3" />
                        AI Handling
                      </>
                    )}
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {detail.shipment.brand_name} ·{" "}
                  {humanizeLanguage(detail.conversation.language)} ·{" "}
                  <span className="font-mono">{detail.shipment.customer_phone_masked}</span>
                </p>
              </div>

              <div className="flex items-center gap-2">
                <Button asChild variant="ghost" size="sm" className="h-8 px-2 text-xs">
                  <Link href={`/chat/${encodeURIComponent(detail.conversation.id)}`}>
                    <ExternalLink className="h-3.5 w-3.5" />
                    Chat View
                  </Link>
                </Button>
                {isHumanControlled ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actionBusy}
                    onClick={() => void handleTakeoverOrRelease("release")}
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                    Release to AI
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    disabled={actionBusy || isOptedOut}
                    onClick={() => void handleTakeoverOrRelease("takeover")}
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    Take Over
                  </Button>
                )}
              </div>
            </div>

            {actionError && (
              <div className="border-b border-danger-border bg-danger-soft px-4 py-2 text-xs text-danger flex items-center justify-between gap-2">
                <span>{actionError}</span>
                {actionError.toLowerCase().includes("auth") && (
                  <Link href="/login" className="font-semibold underline shrink-0">
                    Sign in
                  </Link>
                )}
              </div>
            )}

            {/* Messages */}
            <div className="flex-1 overflow-y-auto bg-chat-canvas p-4 space-y-3">
              {detail.messages.map((m, idx) => {
                if (m.sender === "system") {
                  return (
                    <div key={m.id} className="flex justify-center">
                      <span className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] text-muted-foreground">
                        {m.body}
                      </span>
                    </div>
                  );
                }
                const isCustomer = m.sender === "customer";
                return (
                  <motion.div
                    key={m.id}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, delay: Math.min(idx * 0.02, 0.16) }}
                    className={cn(
                      "flex flex-col gap-0.5",
                      isCustomer ? "items-start" : "items-end"
                    )}
                  >
                    <span className="px-1 text-[10px] font-medium text-subtle-foreground uppercase">
                      {m.sender === "customer"
                        ? "Customer"
                        : m.sender === "human"
                          ? "Operator"
                          : "AI Agent"}
                      {m.intent ? ` · ${m.intent}` : ""}
                    </span>
                    <div
                      className={cn(
                        "max-w-[85%] rounded-xl px-3.5 py-2 text-xs leading-relaxed shadow-[0_1px_1px_rgba(25,60,53,0.05)]",
                        isCustomer
                          ? "border border-border bg-surface text-foreground rounded-tl-sm"
                          : m.sender === "human"
                            ? "bg-accent text-accent-foreground rounded-tr-sm"
                            : "bg-primary text-primary-foreground rounded-tr-sm"
                      )}
                    >
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                      <p
                        className={cn(
                          "mt-1 text-right text-[10px] tabular-nums",
                          isCustomer ? "text-subtle-foreground" : "opacity-75"
                        )}
                      >
                        {formatDateTimeIst(m.created_at)}
                      </p>
                    </div>
                  </motion.div>
                );
              })}
            </div>

            {/* Operator Composer */}
            {isOptedOut ? (
              <div className="flex items-center gap-2 border-t border-border bg-surface-elevated px-4 py-3 text-xs text-muted-foreground">
                <Ban className="h-4 w-4 text-danger shrink-0" />
                <span>
                  Customer opted out (STOP). Outbound replies are permanently blocked.
                </span>
              </div>
            ) : (
              <form
                onSubmit={handleSendOperatorReply}
                className="flex items-center gap-2 border-t border-border bg-surface p-3"
              >
                <Input
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  disabled={!isHumanControlled || actionBusy}
                  placeholder={
                    isHumanControlled
                      ? "Reply as ops specialist (no discount/refund promises)..."
                      : "Click 'Take Over' to pause AI and send a manual reply"
                  }
                  className="text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  disabled={!isHumanControlled || actionBusy || !replyText.trim()}
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </Button>
              </form>
            )}
          </>
        )}
      </section>

      {/* Column 3: Shipment Details & Timeline */}
      <section className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface xl:col-span-4">
        <div className="border-b border-border bg-surface-elevated px-4 py-3">
          <h3 className="text-[13px] font-semibold text-foreground">
            Context &amp; Audit Timeline
          </h3>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-5">
          {!detail ? (
            <p className="text-xs text-muted-foreground">
              Select a conversation to view shipment details and event history.
            </p>
          ) : (
            <>
              <div className="rounded-lg border border-border bg-surface-elevated p-3 space-y-2 text-xs">
                <MetaRow label="Status" value={detail.shipment.tms_status} />
                <MetaRow
                  label="Reason"
                  value={humanizeReasonCode(detail.shipment.reason_code)}
                />
                <MetaRow
                  label="Payment"
                  value={`${detail.shipment.payment_mode} · ${formatInr(detail.shipment.cod_amount)}`}
                />
                <MetaRow
                  label="City / Pin"
                  value={`${detail.shipment.address_city} · ${detail.shipment.address_pincode}`}
                />
                <MetaRow
                  label="Outcome"
                  value={
                    detail.conversation.outcome
                      ? detail.conversation.outcome.replaceAll("_", " ")
                      : "Pending"
                  }
                />
                <MetaRow
                  label="AI Cost"
                  value={`₹${Number(detail.conversation.estimated_cost_inr ?? 0).toFixed(4)}`}
                  mono
                />
              </div>

              <PincodeStatusCard
                pincode={detail.shipment.address_pincode}
                events={detail.timeline}
              />

              {detail.writebacks.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                    TMS Write-backs
                  </p>
                  {detail.writebacks.map((w) => (
                    <div
                      key={w.id}
                      className="rounded-md border border-border bg-surface-elevated px-3 py-2 text-[11px] space-y-0.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium capitalize text-foreground">
                          {w.action.replaceAll("_", " ")}
                        </span>
                        <Badge
                          variant={
                            w.status === "verified"
                              ? "success"
                              : w.status === "failed"
                                ? "danger"
                                : "warning"
                          }
                          className="text-[10px] py-0 px-1.5"
                        >
                          {w.status}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground">
                        Attempts: {w.attempts}
                        {w.verifiedViaReadback ? " · Verified via read-back" : ""}
                      </p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                  Event Timeline
                </p>
                <TimelineView events={detail.timeline} />
              </div>
            </>
          )}
        </div>
      </section>
    </div>
  );
}

function MetaRow({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="text-muted-foreground">{label}</span>
      <span
        className={cn(
          "font-medium text-foreground text-right capitalize",
          mono && "font-mono tabular-nums"
        )}
      >
        {value}
      </span>
    </div>
  );
}
