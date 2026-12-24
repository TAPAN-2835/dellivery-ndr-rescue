import { z } from "zod";
import {
  deliverySlotSchema,
  type DeliverySlot,
} from "@/lib/schemas/ndr";
import type { DelliveryTmsClient, WriteResult } from "@/lib/tms";
import {
  PincodeServiceabilityService,
  type PincodeValidationRecord,
} from "@/lib/tms";
import type { TmsPincodeResponse } from "@/lib/schemas/tms";
import { validateReattemptDate } from "./dates";

/**
 * Controlled tool layer for Dellivery TMS actions.
 * The LLM NEVER invokes these tools directly; the deterministic orchestrator
 * calls them only after schema + business-rule validation and confirmation.
 */

const reattemptArgsSchema = z.object({
  awb: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slot: deliverySlotSchema,
  note: z.string().min(1).max(300),
  conversationId: z.string().optional(),
  now: z.date().optional(),
});

const addressArgsSchema = z.object({
  awb: z.string().min(1),
  line1: z.string().min(3).max(300),
  landmark: z.string().min(2).max(200),
  city: z.string().min(2).max(120),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must be exactly 6 digits"),
  conversationId: z.string().optional(),
});

const prepaidArgsSchema = z.object({
  awb: z.string().min(1),
  conversationId: z.string().optional(),
});

const rtoArgsSchema = z.object({
  awb: z.string().min(1),
  reason: z.string().min(2).max(300),
  conversationId: z.string().optional(),
});

const optOutArgsSchema = z.object({
  awb: z.string().min(1),
  conversationId: z.string().optional(),
});

export interface AgentTools {
  scheduleReattempt(args: {
    awb: string;
    date: string;
    slot: DeliverySlot;
    note: string;
    conversationId?: string;
    now?: Date;
  }): Promise<WriteResult>;
  validatePincode(pincode: string): Promise<TmsPincodeResponse>;
  validatePincodeDetailed?(
    pincode: string,
    originalPincode?: string | null
  ): Promise<PincodeValidationRecord>;
  updateAddress(args: {
    awb: string;
    line1: string;
    landmark: string;
    city: string;
    pincode: string;
    conversationId?: string;
  }): Promise<WriteResult>;
  convertToPrepaid(args: {
    awb: string;
    conversationId?: string;
  }): Promise<WriteResult>;
  confirmRTO(args: {
    awb: string;
    reason: string;
    conversationId?: string;
  }): Promise<WriteResult>;
  optOutCustomer(args: {
    awb: string;
    conversationId?: string;
  }): Promise<WriteResult>;
}

export function createAgentTools(
  tmsClient: DelliveryTmsClient,
  opts?: { pincodeCacheTtlMs?: number }
): AgentTools {
  const pincodeService = new PincodeServiceabilityService({
    checkFn: (pin) => tmsClient.checkPincode(pin),
    ttlMs: opts?.pincodeCacheTtlMs ?? 5 * 60_000,
  });

  return {
    async scheduleReattempt(args) {
      const valid = reattemptArgsSchema.parse(args);
      const dateCheck = validateReattemptDate(valid.date, valid.now);
      if (!dateCheck.valid) {
        throw new Error(
          `Invalid re-attempt date ${valid.date} (${dateCheck.reason}). Valid IST dates: ${dateCheck.validOptions.join(", ")}`
        );
      }

      return tmsClient.scheduleReattempt(
        valid.awb,
        {
          date: valid.date,
          slot: valid.slot,
          note: valid.note,
        },
        { conversationId: valid.conversationId ?? null }
      );
    },

    async validatePincode(pincode) {
      const record = await pincodeService.validate(pincode);
      if (record.status === "unavailable") {
        throw new Error(record.reason ?? "SERVICEABILITY_UNAVAILABLE");
      }
      return {
        pincode: record.proposedPincode,
        valid: record.valid,
        serviceable: record.serviceable,
      };
    },

    async validatePincodeDetailed(pincode, originalPincode = null) {
      return pincodeService.validate(pincode, originalPincode);
    },

    async updateAddress(args) {
      const valid = addressArgsSchema.parse(args);
      const pinCheck = await tmsClient.checkPincode(valid.pincode);
      if (!pinCheck.valid) {
        throw new Error(`Invalid pincode: ${valid.pincode}`);
      }
      if (!pinCheck.serviceable) {
        throw new Error(`Pincode ${valid.pincode} is not serviceable`);
      }

      return tmsClient.updateAddress(
        valid.awb,
        {
          line1: valid.line1,
          landmark: valid.landmark,
          city: valid.city,
          pincode: valid.pincode,
        },
        {
          conversationId: valid.conversationId ?? null,
          skipPincodeCheck: true, // just verified above
        }
      );
    },

    async convertToPrepaid(args) {
      const valid = prepaidArgsSchema.parse(args);
      return tmsClient.convertToPrepaid(valid.awb, {
        conversationId: valid.conversationId ?? null,
      });
    },

    async confirmRTO(args) {
      const valid = rtoArgsSchema.parse(args);
      return tmsClient.confirmRto(
        valid.awb,
        { reason: valid.reason },
        { conversationId: valid.conversationId ?? null }
      );
    },

    async optOutCustomer(args) {
      const valid = optOutArgsSchema.parse(args);
      return tmsClient.optOutCustomer(valid.awb, {
        conversationId: valid.conversationId ?? null,
      });
    },
  };
}
