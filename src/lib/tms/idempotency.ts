import crypto from "node:crypto";
import type { TmsShipmentResponse } from "@/lib/schemas/tms";

export type TmsWriteAction =
  | "reattempt"
  | "address_update"
  | "prepaid"
  | "rto"
  | "opt_out";

/**
 * Canonical JSON serialization with sorted object keys so equivalent payloads
 * always produce the exact same Idempotency-Key.
 */
export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`).join(",")}}`;
}

/**
 * Build a deterministic, stable Idempotency-Key for a logical TMS write.
 * Retrying the same logical action MUST always reuse this exact key.
 */
export function buildIdempotencyKey(params: {
  awb: string;
  action: TmsWriteAction;
  payload: Record<string, unknown>;
  scope?: string;
}): string {
  const input = [
    params.scope ?? "default",
    params.awb.trim().toUpperCase(),
    params.action,
    canonicalStringify(params.payload),
  ].join("|");

  const digest = crypto.createHash("sha256").update(input).digest("hex");
  return `dlv_${params.action}_${digest.slice(0, 32)}`;
}

function normalizeText(value: string | undefined | null): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Verify whether a write mutation is already reflected in the shipment's live
 * TMS state or timeline (used after lost responses / timeouts / 5xx).
 */
export function verifyMutationInShipment(
  shipment: TmsShipmentResponse,
  action: TmsWriteAction,
  payload: Record<string, unknown>
): boolean {
  switch (action) {
    case "reattempt": {
      const targetDate = String(payload.date ?? "");
      const targetSlot = String(payload.slot ?? "");
      if (
        shipment.status === "REATTEMPT_SCHEDULED" &&
        shipment.next_attempt?.date === targetDate &&
        shipment.next_attempt?.slot === targetSlot
      ) {
        return true;
      }
      return shipment.timeline.some(
        (ev) =>
          ev.event === "REATTEMPT_SCHEDULED" &&
          ev.detail.includes(targetDate) &&
          ev.detail.includes(targetSlot)
      );
    }

    case "address_update": {
      const targetLine1 = normalizeText(String(payload.line1 ?? ""));
      const targetPin = normalizeText(String(payload.pincode ?? ""));
      const targetLandmark = normalizeText(String(payload.landmark ?? ""));
      const stateMatches =
        normalizeText(shipment.address.pincode) === targetPin &&
        normalizeText(shipment.address.line1) === targetLine1 &&
        (!targetLandmark ||
          !shipment.address.landmark ||
          normalizeText(shipment.address.landmark) === targetLandmark);

      if (stateMatches) return true;

      return shipment.timeline.some(
        (ev) =>
          ev.event === "ADDRESS_UPDATED" &&
          normalizeText(ev.detail).includes(targetPin) &&
          normalizeText(ev.detail).includes(targetLine1)
      );
    }

    case "prepaid": {
      if (
        shipment.payment_mode === "PREPAID_PENDING" ||
        shipment.payment_mode === "PREPAID" ||
        Boolean(shipment.payment_link)
      ) {
        return true;
      }
      return shipment.timeline.some((ev) => ev.event === "PAYMENT_LINK_SENT");
    }

    case "rto": {
      if (shipment.status === "RTO_CONFIRMED") return true;
      return shipment.timeline.some((ev) => ev.event === "RTO_CONFIRMED");
    }

    case "opt_out": {
      if (shipment.opted_out === true) return true;
      return shipment.timeline.some((ev) => ev.event === "CUSTOMER_OPTED_OUT");
    }
  }
}
