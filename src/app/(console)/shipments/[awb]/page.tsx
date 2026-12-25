import Link from "next/link";
import { ArrowLeft, ExternalLink, MessageSquare, Package } from "lucide-react";
import { getShipmentTimelineByAwb } from "@/lib/db/ops-queries";
import {
  formatDateTimeIst,
  formatInr,
  humanizeLanguage,
  humanizeReasonCode,
} from "@/lib/utils";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  EmptyState,
  ErrorBanner,
  SetupRequiredBanner,
} from "@/components/shared/state-views";
import { TimelineView } from "@/components/ops/timeline-view";
import { StartChatButton } from "@/components/ops/start-chat-button";
import { PincodeStatusCard } from "@/components/ops/pincode-status-card";
import {
  RescueJourneyStepper,
  WritebackStatusMark,
} from "@/components/reactbits-adapters/rescue-journey";

export const dynamic = "force-dynamic";

export default async function ShipmentDetailPage({
  params,
}: {
  params: Promise<{ awb: string }>;
}) {
  const { awb } = await params;
  const res = await getShipmentTimelineByAwb(awb);

  if (!res.configured) {
    return (
      <div className="space-y-4">
        <SetupRequiredBanner missing="database" />
      </div>
    );
  }
  if (res.error) {
    return <ErrorBanner message={res.error} />;
  }
  const { shipment, events, writebacks, latestConversationId } = res.data;
  if (!shipment) {
    return (
      <EmptyState
        icon={<Package className="h-5 w-5" />}
        title={`Shipment ${awb} not found`}
        description="Confirm the AWB exists in the shipments table or run Sync TMS."
        action={
          <Button asChild variant="outline" size="sm">
            <Link href="/shipments">Back to Shipments</Link>
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="icon" className="h-8 w-8">
            <Link href="/shipments" aria-label="Back to shipments">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <h2 className="font-mono text-lg font-semibold text-foreground">
              {shipment.awb}
            </h2>
            <p className="text-xs text-muted-foreground">
              {shipment.brand_name} · {shipment.ndr_id} ·{" "}
              {humanizeReasonCode(shipment.reason_code)}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {latestConversationId ? (
            <>
              <Button asChild variant="outline" size="sm">
                <Link href={`/chat/${encodeURIComponent(latestConversationId)}`}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  Customer Chat
                </Link>
              </Button>
              <Button asChild size="sm">
                <Link
                  href={`/conversations?id=${encodeURIComponent(latestConversationId)}`}
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  Open in Inbox
                </Link>
              </Button>
            </>
          ) : (
            <StartChatButton awb={shipment.awb} optedOut={shipment.opted_out} />
          )}
        </div>
      </div>

      {/* ReactBits Rescue Journey Stepper (state-driven, never fakes completion) */}
      <Card className="p-5">
        <RescueJourneyStepper
          events={events}
          writebacks={writebacks}
          tmsStatus={shipment.tms_status}
          optedOut={shipment.opted_out}
          orientation="horizontal"
        />
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-1">
          <Card>
            <CardHeader>
              <CardTitle>Shipment Snapshot</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="TMS Status" value={shipment.tms_status} />
              <Row label="NDR Status" value={shipment.ndr_status} />
              <Row
                label="Payment Mode"
                value={`${shipment.payment_mode} (${formatInr(shipment.cod_amount)})`}
              />
              <Row
                label="Language"
                value={humanizeLanguage(shipment.preferred_language)}
              />
              <Row label="Phone (Masked)" value={shipment.customer_phone_masked} mono />
              <Row
                label="Location"
                value={`${shipment.address_city} · ${shipment.address_pincode}`}
              />
              <Row
                label="Attempted"
                value={formatDateTimeIst(shipment.attempted_at)}
              />
              <Row
                label="Next Attempt"
                value={
                  shipment.next_attempt_date
                    ? `${shipment.next_attempt_date} (${shipment.next_attempt_slot ?? ""})`
                    : "—"
                }
              />
              <Row
                label="Opted Out"
                value={shipment.opted_out ? "Yes (STOP enforced)" : "No"}
              />
            </CardContent>
          </Card>

          <PincodeStatusCard pincode={shipment.address_pincode} events={events} />

          <Card>
            <CardHeader>
              <CardTitle>TMS Write-back Ledger</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              {writebacks.length === 0 ? (
                <p className="text-muted-foreground">No TMS write-backs yet.</p>
              ) : (
                writebacks.map((wb) => (
                  <div
                    key={wb.id}
                    className="rounded-md border border-border bg-surface-elevated p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium capitalize text-foreground">
                        {wb.action.replaceAll("_", " ")}
                      </span>
                      <WritebackStatusMark status={wb.status} size={15} />
                    </div>
                    <p className="font-mono text-[10px] text-subtle-foreground truncate">
                      Key: {wb.idempotencyKey}
                    </p>
                    <p className="text-[10px] text-muted-foreground">
                      Attempts: {wb.attempts}
                      {wb.verifiedViaReadback ? " · Read-back verified" : ""}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>

        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Per-Shipment Event Timeline</CardTitle>
          </CardHeader>
          <CardContent>
            <TimelineView events={events} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2 last:border-0 last:pb-0">
      <span className="text-muted-foreground">{label}</span>
      <span className={`font-medium text-foreground text-right ${mono ? "font-mono" : ""}`}>
        {value}
      </span>
    </div>
  );
}
