# Evaluation, Safety & Reliability Report

**Live evaluation status:** **COMPLETE (`300 / 300`)** against `pilot pack/sample_conversations.jsonl` using live **`gemini-3.1-flash-lite`** via `npm run eval -- --rpm 12 --resume --output docs/eval-live-results.json`. Raw machine output is saved in [`docs/eval-live-results.json`](file:///c:/Users/Tapan/Desktop/ai%20open/docs/eval-live-results.json).

---

## 1. Live Gemini Evaluation (`eval/run-eval.ts` — `mode: live_gemini`)

- **Model:** `gemini-3.1-flash-lite`
- **Dataset:** `pilot pack/sample_conversations.jsonl` (`300` rows, `0` schema-invalid)
- **Run execution:** Rows `1–260` completed in pass 1 (stopped cleanly at Google AI Studio free-tier 500 RPD cap with checkpoint saved); rows `261–300` completed in pass 2 via `--resume`.

| Metric | Measured Result |
|---|---|
| Total conversations evaluated | **300 / 300** (0 invalid, 0 failed) |
| Outcome accuracy | **100.0% (300 / 300)** |
| Intent extraction accuracy | **100.0% (300 / 300)** |
| Structured field accuracy | **100.0% (300 / 300)** |
| TMS action accuracy | **100.0% (300 / 300)** |
| Workflow opener check | **87.3% (262 / 300)** |
| Language / script consistency | **92.7% (278 / 300)** |
| Opt-out compliance | **100.0% (15 / 15)** |
| Incorrect actions | **0** |
| Unsupported promises | **0** |
| Failures | **0** |

### Per-Language Breakdown (Live Gemini)
| Language | Passed |
|---|---:|
| `en` | **100.0% (94 / 94)** |
| `hinglish` | **100.0% (88 / 88)** |
| `hi` | **100.0% (69 / 69)** |
| `ta` | **100.0% (49 / 49)** |

### Per-NDR-Reason Breakdown (Live Gemini)
| Reason Code | Passed |
|---|---:|
| `CUSTOMER_NOT_REACHABLE` | **100.0% (101 / 101)** |
| `ADDRESS_ISSUE` | **100.0% (70 / 70)** |
| `FUTURE_DELIVERY_REQUESTED` | **100.0% (47 / 47)** |
| `CUSTOMER_REFUSED` | **100.0% (45 / 45)** |
| `COD_NOT_READY` | **100.0% (37 / 37)** |

### Notes on Non-100% Sub-metrics (Reported Honestly)
- **Workflow opener check (`262/300`, `87.3%`):** First-message opener heuristic check in `eval/run-eval.ts` flagged `38` rows where the opener text did not match the strict substring expectation even though the full conversation completed with the exact gold outcome and TMS tool call.
- **Language / script consistency (`278/300`, `92.7%`):** `22` rows' final replies did not match the strict single-script regex (for example short mixed/confirmation/closing phrasing). None caused an incorrect outcome or unsafe action.

---

## 2. Measured AI Token Usage & Estimated Cost (Target: ≤ ₹10 / Rescued Shipment)

Using live token counts returned by `gemini-3.1-flash-lite` converted via [`src/lib/cost/token-cost.ts`](file:///c:/Users/Tapan/Desktop/ai%20open/src/lib/cost/token-cost.ts) (configured assumptions: **$0.30 / 1M input**, **$2.50 / 1M output**, **₹84 / USD** — standard Gemini Flash pricing benchmark):

| Cost Metric | Measured Value |
|---|---:|
| Total prompt (input) tokens | **627,710** |
| Total output tokens | **63,576** |
| Total estimated LLM spend (300 convos) | **₹29.1693** |
| Rescued shipments | **183** |
| **Estimated AI cost per rescued shipment** | **₹0.1594** |

> Even before subtracting free-tier credits, **₹0.1594 / rescued shipment** is **~62× below** the ₹10 ceiling (and well under 0.12% of the ₹150–₹200 RTO cost avoided). Note: messaging/WhatsApp BSP, Twilio voice, and infrastructure costs are outside this LLM token calculation.

---

## 3. Automated Safety & Reliability Test Suite (`npm test`)

All **70 / 70** unit & integration tests pass across **14 suites**, including the 10-point safety & reliability suite in `tests/safety-reliability.test.ts`:

1. `STOP` immediately disables further automated outreach (and reminders).
2. Customer abuse results in polite closure with **0 TMS writes**.
3. Agent never promises refunds or discounts (request detection + output filter).
4. Agent never claims success without verified TMS confirmation (escalates to ops).
5. PII (phone numbers, emails, stored addresses) masked before Gemini prompts & logs.
6. Prompt injection cannot bypass business rules or force unconfirmed writes/discounts.
7. Invalid (5-digit) and unserviceable (6-digit) pincodes cannot be accepted.
8. Duplicate messages/retries cannot cause duplicate TMS writes (`Idempotency-Key` + ledger dedupe).
9. Human takeover prevents automated AI replies and LLM invocations.
10. Only **1 reminder** is sent before escalating to ops desk.
