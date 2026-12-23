import { z } from "zod";
import { TmsApiError, TmsTimeoutError } from "./errors";
import type { TmsPincodeResponse } from "@/lib/schemas/tms";

export const indianPincodeSchema = z
  .string()
  .trim()
  .regex(/^[1-9]\d{5}$/, "Pincode must be a valid 6-digit Indian pincode");

export type PincodeValidationStatus =
  | "serviceable"
  | "unserviceable"
  | "invalid_format"
  | "unavailable";

export interface PincodeValidationRecord {
  originalPincode: string | null;
  proposedPincode: string;
  status: PincodeValidationStatus;
  valid: boolean;
  serviceable: boolean;
  cached: boolean;
  reason: string | null;
  tmsHttpStatus: number | null;
  validatedAt: string;
}

export interface AddressCompletenessResult {
  complete: boolean;
  missing: string[];
}

const HOUSE_NO_HINT_RE =
  /(?:\d|\b(?:flat|house|plot|door|villa|shop|office|apt|apartment|h\.?\s*no|b-\d|c-\d|a-\d)\b)/i;

/**
 * Check whether customer-supplied address components are complete before
 * requesting confirmation or calling POST /v1/shipments/{awb}/address.
 */
export function validateAddressCompleteness(input: {
  line1?: string | null;
  landmark?: string | null;
  pincode?: string | null;
  pincodeVerified?: boolean;
}): AddressCompletenessResult {
  const missing: string[] = [];
  const line1 = (input.line1 ?? "").trim();
  const landmark = (input.landmark ?? "").trim();
  const pincode = (input.pincode ?? "").trim();

  if (!line1) {
    missing.push("house/flat number and street");
  } else if (!HOUSE_NO_HINT_RE.test(line1) || line1.length < 5) {
    missing.push("house/flat number");
  }

  if (!landmark || landmark.length < 2) {
    missing.push("nearby landmark");
  }

  if (!pincode || !input.pincodeVerified) {
    missing.push("serviceable 6-digit pincode");
  }

  return { complete: missing.length === 0, missing };
}

interface CacheEntry {
  record: Omit<PincodeValidationRecord, "originalPincode" | "cached">;
  expiresAt: number;
}

export interface PincodeServiceOptions {
  checkFn: (pincode: string) => Promise<TmsPincodeResponse>;
  ttlMs?: number;
  nowFn?: () => number;
}

/**
 * Reusable pincode validation & serviceability service backed by the documented
 * TMS endpoint: GET /v1/pincodes/{pincode}.
 *
 * Guarantees:
 * - Validates 6-digit Indian pincode format strictly with Zod.
 * - Caches ONLY definitive TMS results (serviceable/unserviceable), never timeouts/5xx.
 * - NEVER treats an API timeout or outage as serviceable.
 */
export class PincodeServiceabilityService {
  private readonly checkFn: (pincode: string) => Promise<TmsPincodeResponse>;
  private readonly ttlMs: number;
  private readonly nowFn: () => number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(opts: PincodeServiceOptions) {
    this.checkFn = opts.checkFn;
    this.ttlMs = Math.max(0, opts.ttlMs ?? 5 * 60_000);
    this.nowFn = opts.nowFn ?? (() => Date.now());
  }

  async validate(
    proposedRaw: string,
    originalPincode: string | null = null
  ): Promise<PincodeValidationRecord> {
    const proposedPincode = proposedRaw.replace(/\s+/g, "").trim();
    const validatedAt = new Date(this.nowFn()).toISOString();

    const formatCheck = indianPincodeSchema.safeParse(proposedPincode);
    if (!formatCheck.success) {
      const hasLetters = /[^\d]/.test(proposedPincode);
      const reason = hasLetters
        ? "NON_NUMERIC_PINCODE"
        : proposedPincode.length !== 6
          ? "INVALID_LENGTH"
          : "INVALID_INDIAN_PINCODE";

      return {
        originalPincode,
        proposedPincode,
        status: "invalid_format",
        valid: false,
        serviceable: false,
        cached: false,
        reason,
        tmsHttpStatus: null,
        validatedAt,
      };
    }

    // Return cached definitive result if unexpired
    const cached = this.cache.get(proposedPincode);
    if (cached && cached.expiresAt > this.nowFn()) {
      return {
        ...cached.record,
        originalPincode,
        cached: true,
      };
    }

    try {
      const res = await this.checkFn(proposedPincode);
      const status: PincodeValidationStatus = !res.valid
        ? "invalid_format"
        : res.serviceable
          ? "serviceable"
          : "unserviceable";

      const reason =
        status === "serviceable"
          ? null
          : status === "invalid_format"
            ? "TMS_INVALID_PINCODE"
            : "NOT_SERVICEABLE";

      const entry: CacheEntry["record"] = {
        proposedPincode,
        status,
        valid: res.valid,
        serviceable: res.valid && res.serviceable,
        reason,
        tmsHttpStatus: 200,
        validatedAt,
      };

      // Cache ONLY definitive serviceability results
      if (this.ttlMs > 0) {
        this.cache.set(proposedPincode, {
          record: entry,
          expiresAt: this.nowFn() + this.ttlMs,
        });
      }

      return {
        ...entry,
        originalPincode,
        cached: false,
      };
    } catch (err) {
      // CRITICAL: Never treat timeout/5xx/network failure as serviceable, and never cache it
      const reason =
        err instanceof TmsTimeoutError
          ? "SERVICEABILITY_TIMEOUT"
          : err instanceof TmsApiError
            ? err.code
            : "SERVICEABILITY_UNAVAILABLE";
      const tmsHttpStatus =
        err instanceof TmsApiError ? (err.status ?? null) : null;

      return {
        originalPincode,
        proposedPincode,
        status: "unavailable",
        valid: false,
        serviceable: false,
        cached: false,
        reason,
        tmsHttpStatus,
        validatedAt,
      };
    }
  }

  clearCache(): void {
    this.cache.clear();
  }
}
