"use client";

import * as React from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import {
  AlertCircle,
  ExternalLink,
  Loader2,
  MessageSquare,
  PanelRightOpen,
  X,
} from "lucide-react";
import type { ShipmentEventRow, ShipmentRow } from "@/lib/types/database";
import {
  formatDateTimeIst,
  formatInr,
  humanizeLanguage,
  humanizeReasonCode,
} from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { TimelineView } from "./timeline-view";
import { PincodeStatusCard } from "./pincode-status-card";
import { StartChatButton } from "./start-chat-button";
import {
  RescueJourneyStepper,
  WritebackStatusMark,
} from "@/components/reactbits-adapters/rescue-journey";

interface DrawerPayload {
  shipment: ShipmentRow | null;
  events: ShipmentEventRow[];
  writebacks: Array<{
    id: string;
    action: string;
    status: string;
    attempts: number;
    verifiedViaReadback: boolean;
    idempotencyKey: string;
  }>;
  latestConversationId: string | null;
}

export function ShipmentDrawerTrigger({ awb }: { awb: string }) {
  const [open, setOpen] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [data, setData] = React.useState<DrawerPayload | null>(null);

  const loadTimeline = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/ops/shipments/${encodeURIComponent(awb)}/timeline`,
        { cache: "no-store" }
      );
      const json = (await res.json().catch(() => ({}))) as DrawerPayload & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error ?? `Failed to load (${res.status})`);
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, [awb]);

  React.useEffect(() => {
    if (!open) return;
    void loadTimeline();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, loadTimeline]);

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-7 px-2 text-[11px]"
        onClick={() => setOpen(true)}
        aria-label={`Inspect ${awb}`}
      >
        <PanelRightOpen className="h-3.5 w-3.5" />
        Inspect
      </Button>

      <AnimatePresence>
        {open && (
          <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label={`Shipment ${awb} details`}>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 bg-black/40 backdrop-blur-[1px]"
              onClick={() => setOpen(false)}
            />
            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ type: "spring", stiffness: 380, damping: 36 }}
              className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-border bg-surface text-foreground shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    Shipment Inspector
                  </p>
                  <p className="truncate font-mono text-sm font-semibold text-foreground">
                    {awb}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm" className="h-7 text-[11px]">
                    <Link href={`/shipments/${encodeURIComponent(awb)}`}>
                      <ExternalLink className="h-3 w-3" />
                      Full Page
                    </Link>
                  </Button>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
                    aria-label="Close drawer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-5 text-left">
                {loading ? (
                  <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading timeline...
                  </div>
                ) : error ? (
                  <div className="rounded-lg border border-danger-border bg-danger-soft p-4 space-y-2 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-danger">
                      <AlertCircle className="h-4 w-4" />
                      Unable to load shipment details
                    </div>
                    <p className="text-muted-foreground">{error}</p>
                    {error.toLowerCase().includes("auth") && (
                      <Button asChild size="sm" className="mt-1">
                        <Link href="/login">Sign in</Link>
                      </Button>
                    )}
                  </div>
                ) : data?.shipment ? (
                  <>
                    <RescueJourneyStepper
                      events={data.events}
                      writebacks={data.writebacks}
                      tmsStatus={data.shipment.tms_status}
                      optedOut={data.shipment.opted_out}
                      orientation="vertical"
                    />

                    <div className="rounded-lg border border-border bg-surface-elevated p-3.5 space-y-2 text-xs">
                      <DrawerRow label="Brand" value={data.shipment.brand_name} />
                      <DrawerRow label="Reason" value={humanizeReasonCode(data.shipment.reason_code)} />
                      <DrawerRow label="TMS Status" value={data.shipment.tms_status} />
                      <DrawerRow
                        label="Payment"
                        value={`${data.shipment.payment_mode} · ${formatInr(data.shipment.cod_amount)}`}
                      />
                      <DrawerRow
                        label="Language"
                        value={humanizeLanguage(data.shipment.preferred_language)}
                      />
                      <DrawerRow
                        label="Attempted"
                        value={formatDateTimeIst(data.shipment.attempted_at)}
                      />
                      <DrawerRow
                        label="Phone (Masked)"
                        value={data.shipment.customer_phone_masked}
                        mono
                      />
                    </div>

                    <div className="flex items-center gap-2">
                      {data.latestConversationId ? (
                        <Button asChild size="sm" className="flex-1">
                          <Link
                            href={`/conversations?id=${encodeURIComponent(data.latestConversationId)}`}
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            Open in Live Conversations
                          </Link>
                        </Button>
                      ) : (
                        <StartChatButton
                          awb={data.shipment.awb}
                          optedOut={data.shipment.opted_out}
                        />
                      )}
                    </div>

                    <PincodeStatusCard
                      pincode={data.shipment.address_pincode}
                      events={data.events}
                    />

                    {data.writebacks.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                          TMS Write-back Ledger
                        </p>
                        {data.writebacks.map((wb) => (
                          <div
                            key={wb.id}
                            className="rounded-md border border-border bg-surface p-2.5 text-[11px] space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium capitalize text-foreground">
                                {wb.action.replaceAll("_", " ")}
                              </span>
                              <WritebackStatusMark status={wb.status} size={14} />
                            </div>
                            <p className="truncate font-mono text-[10px] text-subtle-foreground">
                              {wb.idempotencyKey}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="space-y-3">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-subtle-foreground">
                        Event Timeline
                      </p>
                      <TimelineView events={data.events} />
                    </div>
                  </>
                ) : (
                  <p className="text-xs text-muted-foreground">No record found.</p>
                )}
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}

function DrawerRow({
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
      <span className={`font-medium text-foreground text-right ${mono ? "font-mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}
