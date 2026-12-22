import { z } from "zod";

export const ndrReasonCodeSchema = z.enum([
  "CUSTOMER_NOT_REACHABLE",
  "ADDRESS_ISSUE",
  "FUTURE_DELIVERY_REQUESTED",
  "CUSTOMER_REFUSED",
  "COD_NOT_READY",
]);

export const supportedLanguageSchema = z.enum(["en", "hi", "hinglish", "ta"]);

export const preferredLanguageSchema = z
  .enum(["en", "hi", "ta"])
  .nullable();

export const paymentModeSchema = z.enum(["COD", "PREPAID_PENDING", "PREPAID"]);

export const deliverySlotSchema = z.enum(["morning", "afternoon", "evening"]);

export const ndrItemSchema = z.object({
  sku: z.string().min(1),
  name: z.string().min(1),
  qty: z.number().int().positive(),
});

export const ndrCustomerSchema = z.object({
  name: z.string().min(1),
  phone: z.string().regex(/^\d{10}$/, "Phone must be 10 digits"),
  preferred_language: preferredLanguageSchema,
});

export const ndrAddressSchema = z.object({
  line1: z.string().min(1),
  landmark: z.string().optional(),
  city: z.string().min(1),
  pincode: z.string().regex(/^\d{6}$/, "Pincode must be 6 digits"),
});

/**
 * Matches exact schema of pilot pack/ndr_events.jsonl (2,000 rows)
 * and TMS GET /v1/ndr items.
 */
export const ndrEventSchema = z.object({
  ndr_id: z.string().min(1),
  awb: z.string().min(1),
  brand: z.string().min(1),
  reason_code: ndrReasonCodeSchema,
  courier_remark: z.string(),
  attempt_no: z.number().int().positive(),
  attempted_at: z.string().datetime({ offset: true }),
  payment_mode: paymentModeSchema,
  cod_amount: z.number().int().nonnegative(),
  customer: ndrCustomerSchema,
  address: ndrAddressSchema,
  items: z.array(ndrItemSchema).min(1),
  status: z.enum(["open", "closed"]).optional(),
});

export type NdrReasonCode = z.infer<typeof ndrReasonCodeSchema>;
export type SupportedLanguage = z.infer<typeof supportedLanguageSchema>;
export type DeliverySlot = z.infer<typeof deliverySlotSchema>;
export type PaymentMode = z.infer<typeof paymentModeSchema>;
export type NdrEvent = z.infer<typeof ndrEventSchema>;
