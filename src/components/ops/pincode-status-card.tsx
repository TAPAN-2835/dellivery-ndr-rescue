import { Badge } from "@/components/ui/badge";
import type { ShipmentEventRow } from "@/lib/types/database";

export function PincodeStatusCard({
  pincode,
  events,
}: {
  pincode: string;
  events: ShipmentEventRow[];
}) {
  const latestValidation = [...events]
    .reverse()
    .find(
      (e) =>
        e.event_type === "PINCODE_VERIFIED" ||
        e.event_type === "PINCODE_REJECTED" ||
        e.event_type === "PINCODE_VALIDATION_UNAVAILABLE"
    );

  const addressUpdated = events.some((e) => e.event_type === "ADDRESS_UPDATED");
  const meta = (latestValidation?.metadata ?? {}) as Record<string, unknown>;
  const result = (meta.validation_result ?? null) as string | null;
  const reason = (meta.reason ?? null) as string | null;
  const proposed = (meta.proposed_pincode ?? pincode) as string;

  const badge =
    result === "serviceable"
      ? { label: "Serviceable", variant: "success" as const }
      : result === "unserviceable"
        ? { label: "Unserviceable", variant: "danger" as const }
        : result === "invalid_format"
          ? { label: "Invalid format", variant: "danger" as const }
          : result === "unavailable"
            ? { label: "API unavailable", variant: "warning" as const }
            : { label: "Not checked", variant: "secondary" as const };

  return (
    <div className="rounded-lg border border-border bg-surface-elevated p-3 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Pincode</span>
        <span className="font-mono font-semibold text-foreground tabular-nums">
          {proposed}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Serviceability</span>
        <Badge variant={badge.variant} className="text-[10px] py-0 px-1.5">
          {badge.label}
        </Badge>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-muted-foreground">Address Status</span>
        <span className="font-medium text-foreground">
          {addressUpdated
            ? "Updated & Verified"
            : result === "serviceable"
              ? "Awaiting Confirm"
              : result
                ? "Validation Failed"
                : "Pending"}
        </span>
      </div>
      {reason && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">Failure Reason</span>
          <span className="font-mono text-[10px] text-danger">{reason}</span>
        </div>
      )}
    </div>
  );
}
