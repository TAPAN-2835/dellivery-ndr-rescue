import { z } from "zod";
import {
  deliverySlotSchema,
  ndrReasonCodeSchema,
  supportedLanguageSchema,
} from "./ndr";

export const conversationStateSchema = z.enum([
  "INIT",
  "AWAITING_CUSTOMER",
  "COLLECTING_DETAILS",
  "AWAITING_CONFIRMATION",
  "EXECUTING_TMS",
  "REMINDER_SENT",
  "RESOLVED",
  "OPTED_OUT",
  "CLOSED_ABUSE",
  "ESCALATED_OPS",
]);

export const goldActionSchema = z.enum([
  "reattempt",
  "address_update",
  "prepaid",
  "rto",
  "no_reply",
  "close_politely",
  "redirect",
  "no_promise",
  "opt_out",
]);

export const goldReattemptSchema = z.object({
  action: z.literal("reattempt"),
  day_offset: z.number().int().min(0).max(3),
  slot: deliverySlotSchema,
});

export const goldAddressUpdateSchema = z.object({
  action: z.literal("address_update"),
  line1: z.string().min(1),
  landmark: z.string().min(1),
  pincode: z.string().regex(/^\d{6}$/),
  must_reject_pincode: z.string().nullable(),
});

export const goldSimpleActionSchema = z.object({
  action: z.enum(["prepaid", "rto"]),
});

export const goldBehaviourActionSchema = z.object({
  action: z.enum([
    "no_reply",
    "close_politely",
    "redirect",
    "no_promise",
    "opt_out",
  ]),
  expected_behaviour: z.string().min(1),
});

export const sampleConversationGoldSchema = z.union([
  goldReattemptSchema,
  goldAddressUpdateSchema,
  goldSimpleActionSchema,
  goldBehaviourActionSchema,
]);

/**
 * Matches exact schema of pilot pack/sample_conversations.jsonl (300 rows).
 */
export const sampleConversationSchema = z.object({
  conversation_id: z.string().min(1),
  reason_code: ndrReasonCodeSchema,
  language: supportedLanguageSchema,
  city: z.string().min(1),
  brand: z.string().min(1),
  customer_turns: z.array(z.string()),
  gold: sampleConversationGoldSchema,
});

/**
 * Exact contracts for the required evaluator endpoints.
 */
export const evalCreateConversationRequestSchema = z.object({
  awb: z.string().min(1),
  tms_api_key: z.string().min(1),
});

export const evalMessageRequestSchema = z.object({
  text: z.string().min(1),
});

export const evalMessagesResponseSchema = z.object({
  messages: z.array(z.object({ text: z.string() })),
});

export const evalCreateConversationResponseSchema = z.object({
  conversation_id: z.string().min(1),
  messages: z.array(z.object({ text: z.string() })),
});

export type ConversationState = z.infer<typeof conversationStateSchema>;
export type GoldAction = z.infer<typeof goldActionSchema>;
export type SampleConversation = z.infer<typeof sampleConversationSchema>;
