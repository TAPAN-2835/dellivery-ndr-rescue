import { z } from "zod";
import {
  deliverySlotSchema,
  ndrAddressSchema,
  ndrEventSchema,
  paymentModeSchema,
} from "./ndr";

/**
 * Live-probed TMS Sandbox API contracts
 * Base URL: https://d2fx6o52qv8n2b.cloudfront.net
 */

export const tmsErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
  }),
});

export const tmsTenantResponseSchema = z.object({
  tenant_id: z.string(),
  api_key: z.string(),
  ndr_events: z.number().int(),
});

export const tmsNdrListResponseSchema = z.object({
  data: z.array(ndrEventSchema),
  page: z.number().int().positive(),
  per_page: z.number().int().positive(),
  total: z.number().int().nonnegative(),
  next_page: z.number().int().positive().nullable(),
});

export const tmsTimelineEventSchema = z.object({
  at: z.string(),
  event: z.string(),
  detail: z.string(),
});

export const tmsShipmentStatusSchema = z.enum([
  "NDR",
  "REATTEMPT_SCHEDULED",
  "RTO_CONFIRMED",
]);

export const tmsShipmentResponseSchema = z.object({
  awb: z.string(),
  brand: z.string(),
  status: tmsShipmentStatusSchema,
  payment_mode: paymentModeSchema,
  cod_amount: z.number().int().nonnegative(),
  address: ndrAddressSchema,
  next_attempt: z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      slot: deliverySlotSchema,
    })
    .nullable(),
  opted_out: z.boolean(),
  payment_link: z.string().nullable().optional(),
  timeline: z.array(tmsTimelineEventSchema),
});

export const tmsWriteSnapshotResponseSchema = z.object({
  awb: z.string(),
  status: tmsShipmentStatusSchema,
  next_attempt: z
    .object({
      date: z.string(),
      slot: deliverySlotSchema,
    })
    .nullable(),
  address: z.object({
    line1: z.string(),
    landmark: z.string().optional(),
    city: z.string(),
    pincode: z.string(),
  }),
  payment_mode: paymentModeSchema,
  payment_link: z.string().nullable().optional(),
  opted_out: z.boolean(),
});

export const tmsPincodeResponseSchema = z.object({
  pincode: z.string(),
  valid: z.boolean(),
  serviceable: z.boolean(),
});

export const tmsReattemptPayloadSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slot: deliverySlotSchema,
  note: z.string().max(300),
});

export const tmsAddressPayloadSchema = z.object({
  line1: z.string().min(1).max(300),
  landmark: z.string().min(1).max(200),
  city: z.string().min(1).max(120),
  pincode: z.string().regex(/^\d{6}$/),
});

export const tmsPaymentModePayloadSchema = z.object({
  mode: z.literal("prepaid"),
});

export const tmsRtoPayloadSchema = z.object({
  reason: z.string().min(1).max(300),
});

export type TmsError = z.infer<typeof tmsErrorSchema>;
export type TmsNdrListResponse = z.infer<typeof tmsNdrListResponseSchema>;
export type TmsShipmentResponse = z.infer<typeof tmsShipmentResponseSchema>;
export type TmsPincodeResponse = z.infer<typeof tmsPincodeResponseSchema>;
export type TmsWriteSnapshot = z.infer<typeof tmsWriteSnapshotResponseSchema>;
