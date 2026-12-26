# Test Results — Dellivery NDR Rescue (Phase 9)

All results below were **actually executed** in this workspace. Tests requiring external credentials (`GEMINI_API_KEY`, Supabase) are explicitly marked **Not Executed (Requires Config)**.

---

## 1. Automated Test Suites (`npm test`)

Total: **46 / 46 passed across 8 suites** (0 failures):

- `DelliveryTmsClient` (8 tests):
  - Pagination (`next_page` traversal to `null`)
  - Rate limiting (`≤ 28 req/min` sliding window + `429 Retry-After` pause)
  - Transient `500`, `502`, `503`, `504` exponential backoff with jitter
  - Lost write response recovery via `GET /v1/shipments/{awb}` read-back (no duplicate POST)
  - Duplicate reschedule & address update prevention via canonical `Idempotency-Key`
  - Non-retry on `401 UNAUTHORIZED` and `409 OPTED_OUT`
  - Request timeouts on reads & unconfirmed writes (reusing same `Idempotency-Key`)
  - HTTP `200` invalid (`41102`) and unserviceable (`999999`) pincode rejection before `/address`
- `NdrConversationOrchestrator` (8 tests):
  - Hinglish re-attempt confirm-before-write
  - Multi-turn 5-digit & unserviceable pincode rejection preserving `line1`/`landmark`
  - Tamil script prepaid conversion & Hindi Devanagari RTO confirmation
  - Polite closure on abuse with zero TMS writes (even containing `"stop"`)
  - `STOP` opt-out once + silent suppression of future messages
  - Off-topic redirect, discount/refund refusal, and 1-reminder cap
  - Escalation on failed TMS write-back (never claims false success)
  - Gemini REST API PII masking verification
- `Customer Chat Scenarios` (3 tests): EN/HI/Hinglish/TA journeys, PII-free chat DTO, `clientMessageId` dedupe cache
- `Evaluator Endpoint Contracts` (3 tests): exact request/response schemas + `ENABLE_EVAL_ENDPOINTS` default `false`
- `Operations Console Metrics & Human Takeover` (2 tests): all 8 KPIs incl. `rtoCount`, LLM pause during human takeover
- `Safety & PII Layer` (6 tests): phone/email/address redaction, delimiter spoofing isolation, opt-out true/false positives (`CONV009`, `CONV061`), promise/abuse/off-topic detectors, IST Sunday date validation, token INR cost math
- `Phase 7: 10-Point Safety & Reliability Suite` (10 tests): all 10 mandated safety invariants
- `Phase 9 QA Audit Regressions` (6 tests):
  - Simultaneous duplicate confirmations serialized (only 1 TMS write)
  - 6 simultaneous TMS calls queued inside 3 req/min window
  - Expanded forbidden promise phrases intercepted
  - Localized missing-address follow-ups (`hi`, `hinglish`, `ta`)
  - Multi-turn incomplete address collection before `updateAddress`
  - `"I never ordered this"` → confirmed RTO

## 2. Live TMS Sandbox Verification (`npm run verify:tms`)

Executed against `https://d2fx6o52qv8n2b.cloudfront.net` (synthetic tenant `t84b1231e`, key redacted):
- `GET /v1/ndr?status=open&page=1&per_page=2` → `200` (`total=2000`, `next_page=2`)
- `GET /v1/ndr?awb=DLV84B1100000` → `200` (`status=open`, `reason=CUSTOMER_NOT_REACHABLE`)
- `GET /v1/pincodes/560038` → `200` (`valid:true, serviceable:true`)
- `GET /v1/pincodes/999999` → `200` (`valid:true, serviceable:false`)
- `POST /v1/sandbox/ndr` → `201` (`DLVS1AB0D6F4`)
- `POST /reattempt` (called twice) → 2nd call returned `deduplicated: true`
- `POST /address` → `200` (`pincode=560038`, `city=Bengaluru`)
- `POST /payment-mode` → `200` (`mode=PREPAID_PENDING`, payment link returned)
- `POST /rto` → `200` (`status=RTO_CONFIRMED`)
- Final `GET /v1/shipments/DLVS1AB0D6F4` timeline: `['DELIVERY_FAILED', 'REATTEMPT_SCHEDULED', 'ADDRESS_UPDATED', 'PAYMENT_LINK_SENT', 'RTO_CONFIRMED']` (5 unique events)

## 3. 300-Conversation Evaluation Harness (`npm run eval`)

- **Mode executed:** `offline_audit` (`GEMINI_API_KEY` not configured)
- **Schema validity:** `300 / 300` (0 invalid)
- **Deterministic safety pass rate:** `100.0% (300 / 300)`
- **Opt-out compliance:** `100.0% (15 / 15)`, `0` false positives
- **Incorrect actions:** `0` · **Unsupported promises:** `0`
- **By language:** `en` `94/94`, `hinglish` `88/88`, `hi` `69/69`, `ta` `49/49`
- **By reason:** `ADDRESS_ISSUE` `70/70`, `CUSTOMER_NOT_REACHABLE` `101/101`, `CUSTOMER_REFUSED` `45/45`, `FUTURE_DELIVERY_REQUESTED` `47/47`, `COD_NOT_READY` `37/37`
- **Not Executed (Requires Config):** Live Gemini NLU outcome/intent/field accuracy and actual measured token INR cost (`GEMINI_API_KEY=... npm run eval -- --output docs/eval-live-results.json`).

## 4. Build & Static Checks

- `npm run typecheck` (`tsc --noEmit`): **0 errors**
- `npm run lint` (`eslint .`): **0 errors / 0 warnings**
- `npm run build` (`next build`): **0 errors / 0 warnings** (22 routes compiled)
- `npm run import:ndr -- --dry-run`: **2,000 / 2,000 valid NDR events** (0 invalid)
- Secret scan: **0 real secrets** in workspace files
