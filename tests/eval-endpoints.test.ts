import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  evalCreateConversationRequestSchema,
  evalCreateConversationResponseSchema,
  evalMessageRequestSchema,
  evalMessagesResponseSchema,
} from "../src/lib/schemas/conversation";

describe("Evaluator Endpoint Contracts", () => {
  it("validates exact POST /api/eval/conversations request and response schemas", () => {
    const req = evalCreateConversationRequestSchema.safeParse({
      awb: "DLV123456",
      tms_api_key: "key-abc",
    });
    assert.equal(req.success, true);

    const missingKey = evalCreateConversationRequestSchema.safeParse({
      awb: "DLV123456",
    });
    assert.equal(missingKey.success, false);

    const res = evalCreateConversationResponseSchema.safeParse({
      conversation_id: "conv-123",
      messages: [{ text: "Hi! Dellivery here..." }],
    });
    assert.equal(res.success, true);
  });

  it("validates exact POST /api/eval/conversations/{id}/messages request and response schemas", () => {
    const req = evalMessageRequestSchema.safeParse({ text: "Tomorrow morning" });
    assert.equal(req.success, true);

    const empty = evalMessageRequestSchema.safeParse({ text: "" });
    assert.equal(empty.success, false);

    const res = evalMessagesResponseSchema.safeParse({
      messages: [{ text: "Please confirm..." }],
    });
    assert.equal(res.success, true);
  });

  it("keeps ENABLE_EVAL_ENDPOINTS env flag strictly gated (default false)", () => {
    const flag = process.env.ENABLE_EVAL_ENDPOINTS === "true";
    assert.equal(flag, false);
  });
});
