# Architecture — Dellivery NDR Rescue

This document describes the implemented architecture for **Dellivery NDR Rescue**, aligned strictly with the inspected `pilot pack/` datasets, live-probed TMS Sandbox API contracts (`https://d2fx6o52qv8n2b.cloudfront.net`), and deployed Next.js 15 + Supabase + Gemini + Twilio stack.

---

## 1. System Architecture Diagram

```mermaid
flowchart LR
    subgraph TMS["Dellivery TMS Sandbox (30 req/min/key, flaky 5xx)"]
        T_NDR["GET /v1/ndr"]
        T_SHP["GET /v1/shipments/{awb}"]
        T_PIN["GET /v1/pincodes/{pin}"]
        T_WRT["POST reattempt | address | payment-mode | rto | opt-out"]
        T_WH["POST /v1/webhooks (ndr.created)"]
    end

    subgraph App["Next.js 15 App Router (Vercel)"]
        WH["Webhook (/api/webhooks/tms)"]
        SYNC["Sync (/api/tms/sync)"]
        CRON["Cron (/api/cron/reminders)"]
        EVAL["Eval API (/api/eval/conversations*)"]
        CHAT["Customer Chat (/chat, /api/chat/*)"]
        VOICE_API["Voice API (/api/voice/*)"]
        OPS["Ops Console (/dashboard, /shipments, /conversations, /operations, /voice, /analytics, /settings)"]

        subgraph Core["Core Domain Services"]
            CLIENT["TMS Client (Limiter + Retry + Idempotency + Verify)"]
            ORCH["Agent Orchestrator (State Machine + Brand Policy)"]
            PII["PII Masker & Safety Guard"]
            VOICE["Twilio Voice Adapter (TwiML + HMAC-SHA1)"]
            ANALYTICS["Analytics & Cost Engine (Verified Rescues Only)"]
        end
    end

    subgraph Ext["External Services"]
        GEM["Gemini 3.1 Flash-Lite REST (JSON NLU)"]
        TW["Twilio Programmable Voice"]
        DB[("Supabase PostgreSQL (12 Tables + RLS)")]
    end

    T_WH -. "best-effort" .-> WH
    SYNC --> CLIENT
    CLIENT <--> T_NDR
    CLIENT <--> T_SHP
    CLIENT <--> T_PIN
    CLIENT <--> T_WRT

    WH --> ORCH
    SYNC --> DB
    CRON --> ORCH
    EVAL --> ORCH
    CHAT --> ORCH
    OPS --> DB
    OPS --> ORCH
    VOICE_API <--> TW
    VOICE_API --> VOICE
    VOICE --> DB

    ORCH <--> PII
    PII <--> GEM
    ORCH --> CLIENT
    ORCH --> ANALYTICS
    ORCH <--> DB
    CLIENT --> DB
```

---

## 2. Component Responsibilities

| Component | Path | Responsibility |
|---|---|---|
| **TMS Client** | `src/lib/tms/` | Single gateway to Dellivery TMS. Enforces per-`api_key` rate limit (`≤ 30 req/min`), timeouts, exponential backoff + jitter on `5xx`/`429`, pagination (`per_page=50`), deterministic `Idempotency-Key` headers, and read-back verification. |
| **Pincode Service** | `src/lib/tms/pincode-service.ts` | Validates 6-digit Indian pincode format and calls `GET /v1/pincodes/{pincode}` with TTL caching of definitive results only and fail-closed `unavailable` semantics on timeout. |
| **Ingestion** | `src/app/api/webhooks/tms/`, `src/app/api/tms/sync/` | Receives `ndr.created` webhooks (best-effort) and polls `GET /v1/ndr?status=open` (authoritative). Upserts shipments idempotently. |
| **PII Masker & Safety Guard** | `src/lib/safety/` | Masks phone numbers, emails, and stored addresses before Gemini prompts and logs. Enforces opt-out gates, false-positive-safe `STOP` detection, abuse closure, and zero refund/discount promises. |
| **Brand Policies** | `src/lib/brands/` | Loads tenant tone, supported languages, allowed actions, templates, and voice toggle via `loadBrandPolicyFromSupabase()`. Immutable safety rules cannot be overridden. |
| **Agent Orchestrator** | `src/lib/agent/` | Deterministic state machine + Gemini `3.1-flash-lite` structured JSON extraction + Zod schemas + per-conversation async FIFO lock. Executes explicit controlled tools only after confirmation and server validation. |
| **Eval Hooks** | `src/app/api/eval/` | Exact evaluator contracts gated by `ENABLE_EVAL_ENDPOINTS=true`. Executes message handling and verified TMS write-back synchronously before returning `{ messages: [{ text }] }`. |
| **Customer Chat** | `src/app/chat/`, `src/app/api/chat/` | WhatsApp-inspired web chat sharing the exact orchestrator as eval routes. Supports AWB/UUID lookup and lists active PII-free conversations for instant access. |
| **Voice Fallback** | `src/lib/voice/`, `src/app/api/voice/` | Twilio REST adapter with multilingual TwiML `<Gather>`, HMAC-SHA1 webhook verification, trial-account parameter fallback, duplicate-callback dedupe, and strict eligibility guards. |
| **Analytics & Cost Engine** | `src/lib/analytics/`, `src/lib/cost/` | Computes 14 KPIs strictly requiring `tms_writebacks.status = 'verified'` for rescues, estimated RTO avoidance (₹150–₹200 brief range), Gemini token INR cost, and 4 PII-safe CSV exports. |
| **Paginated DB Layer** | `src/lib/db/pagination.ts` | Range-paginates Supabase queries past PostgREST's default 1,000-row cap so `/dashboard` and `/analytics` always aggregate all persisted records. |
| **Operations Console** | `src/app/(console)/` | Authenticated enterprise UI (`/dashboard`, `/shipments`, `/conversations`, `/operations`, `/voice`, `/analytics`, `/settings`, `/settings/brands`) with human takeover, shipment inspector drawer, and audit timelines. |

---

## 3. Verified TMS API Contracts

Probed directly against `https://d2fx6o52qv8n2b.cloudfront.net` using synthetic sandbox tenants (no API keys stored in repo).

- **Authentication:** `Authorization: Bearer <api_key>` (`401 UNAUTHORIZED` on invalid/missing key).
- **Rate Limits & Reliability:** `30 requests/min` per key (`429` + `Retry-After`), random `5xx` responses, and occasional lost HTTP responses after a write commits.
- **Error Envelope:** `{ "error": { "code": string, "message": string } }`. Observed codes: `UNAUTHORIZED` (401), `NOT_FOUND` (404), `OPTED_OUT` (409), `BAD_DATE` (422), `BAD_PINCODE` (422), `NOT_SERVICEABLE` (422).

| Method & Path | Request Payload / Query | Observed Response Format | Notes |
|---|---|---|---|
| `POST /v1/sandbox/tenants` | `{ "name": string }` | `201`: `{ "tenant_id", "api_key", "ndr_events": 2000 }` | Seeds isolated 2,000-event copy |
| `POST /v1/sandbox/ndr` | `{ "reason_code", "language", "customer_name" }` | `201`: NDR event object | Key off `reason_code` primarily |
| `GET /v1/ndr` | `?status=open\|closed&page=1&per_page=50` or `?awb=` | `200`: `{ "data", "page", "per_page", "total", "next_page" }` | `?awb=` includes per-item `"status"` |
| `GET /v1/shipments/{awb}` | — | `200`: Full shipment snapshot + `timeline[]` | Authoritative read-back verification source |
| `GET /v1/pincodes/{pincode}` | — | `200`: `{ "pincode", "valid", "serviceable" }` | **Always HTTP 200** — must check both booleans |
| `POST /v1/shipments/{awb}/reattempt` | `{ "date", "slot", "note" }` | `200`: `status: "REATTEMPT_SCHEDULED"` | `422 BAD_DATE` outside today..+3d IST or Sunday |
| `POST /v1/shipments/{awb}/address` | `{ "line1", "landmark", "city", "pincode" }` | `200`: Updated `address` (preserves status) | `422 BAD_PINCODE` / `NOT_SERVICEABLE` |
| `POST /v1/shipments/{awb}/payment-mode` | `{ "mode": "prepaid" }` | `200`: `payment_mode: "PREPAID_PENDING"`, `payment_link` | `https://pay.dellivery.example/{awb}` |
| `POST /v1/shipments/{awb}/rto` | `{ "reason": string }` | `200`: `status: "RTO_CONFIRMED"` | Moves NDR from `open` to `closed` |
| `POST /v1/shipments/{awb}/opt-out` | `{}` | `200`: `opted_out: true` | Subsequent writes return `409 OPTED_OUT` |
| `POST /v1/webhooks` | `{ "url": string }` | `200`: `{}` | Best-effort delivery |

**Idempotency verified:** Replaying `POST /reattempt` with the same `Idempotency-Key` returns `200` with identical state and no duplicate `REATTEMPT_SCHEDULED` timeline event.

---

## 4. Agent Orchestration (State Machine + Controlled AI)

The LLM **never** invokes TMS APIs directly. Every customer turn runs inside a per-`conversationId` FIFO async lock (`withConversationLock()`):

1. **Opt-Out Gate:** Immediately suppress replies if `opted_out = true` or `state = 'OPTED_OUT'`.
2. **Human Takeover Gate:** If `control_mode = 'human'`, persist customer message and pause AI automation.
3. **PII Redaction & Isolation:** Mask phones, emails, and stored addresses; wrap untrusted customer text inside `<customer_message>` tags with delimiter spoofing stripped.
4. **Structured Understanding (Gemini `3.1-flash-lite` + Zod):** Extracts `detected_language`, `intent`, `slots`, and `confidence`. Includes exponential backoff + jitter and `RetryInfo.retryDelay` / `Retry-After` handling on `429/5xx`.
5. **Deterministic Policy Checks:** False-positive-safe opt-out detection (`CONV009`/`CONV061`), IST date/non-Sunday validation, address completeness + TMS pincode check, and brand-allowed action checks.
6. **Confirm-Before-Write & Controlled Tools:** Only executes `scheduleReattempt`, `validatePincode`, `updateAddress`, `convertToPrepaid`, `confirmRTO`, or `optOutCustomer` after explicit confirmation and deterministic validation.
7. **Output Safety Check:** Blocks accidental refund, discount, or free-delivery promises before persisting and returning.

```mermaid
stateDiagram-v2
    [*] --> AWAITING_CUSTOMER: Outbound opener (reason_code)
    AWAITING_CUSTOMER --> OPTED_OUT: Explicit opt-out (TMS /opt-out)
    AWAITING_CUSTOMER --> CLOSED_ABUSE: Abusive message (no TMS write)
    AWAITING_CUSTOMER --> COLLECTING_DETAILS: Partial / invalid details
    AWAITING_CUSTOMER --> AWAITING_CONFIRMATION: Valid action payload ready
    AWAITING_CUSTOMER --> AWAITING_CUSTOMER: off_topic (redirect) / no_promise
    AWAITING_CUSTOMER --> REMINDER_SENT: No reply (max 1 reminder)
    REMINDER_SENT --> ESCALATED_OPS: Still no reply
    REMINDER_SENT --> COLLECTING_DETAILS: Customer replies
    COLLECTING_DETAILS --> AWAITING_CONFIRMATION: All required fields validated
    AWAITING_CONFIRMATION --> COLLECTING_DETAILS: Customer changes details
    AWAITING_CONFIRMATION --> EXECUTING_TMS: Customer confirms
    EXECUTING_TMS --> RESOLVED: Verified TMS write-back
    EXECUTING_TMS --> ESCALATED_OPS: Unrecoverable TMS error
    RESOLVED --> [*]
    OPTED_OUT --> [*]
    CLOSED_ABUSE --> [*]
```

---

## 5. Database Architecture (Supabase PostgreSQL — 12 Tables + RLS)

Actual tables across migrations `0001_initial_schema.sql`, `0002_voice_calls.sql`, and `0003_brand_configs_extended.sql`:

| Table | Migration | Purpose |
|---|---|---|
| `brand_configs` | `0001` + `0003` | Per-brand tone, languages, allowed/disabled actions, templates, `voice_fallback_enabled`, immutable `allow_discounts = false` & `allow_refund_promises = false` |
| `brand_config_audit_logs` | `0003` | Immutable audit history of admin policy edits |
| `ops_users` | `0001` | Operator allowlist linked to Supabase Auth (`auth_user_id`, `role`, `is_active`) |
| `shipments` | `0001` | Latest NDR & shipment snapshot (unique `awb`, `ndr_id`, masked phone + hash) |
| `conversations` | `0001` | State machine state, `control_mode` (`ai\|human`), `language`, `reminder_count` (`≤ 1`), tokens & INR cost |
| `messages` | `0001` | Full inbound/outbound/system history with redacted variant, intent, and language |
| `shipment_events` | `0001` | Unified per-shipment audit timeline with `dedupe_key` |
| `agent_outcomes` | `0001` | Structured extracted outcomes & validation statuses (e.g., rejected pincode history) |
| `tms_writebacks` | `0001` | Durable write-intent ledger (`idempotency_key` unique, `status`, `attempts`, `verified_via_readback`) |
| `opt_outs` | `0001` | Cross-shipment `phone_hash` opt-out enforcement |
| `agent_reminders` | `0001` | Hard single-reminder tracking (`≤ 1` per conversation) |
| `voice_call_jobs` | `0002` | Idempotent Twilio call jobs (`provider_call_sid`, `status`, `customer_intent`, `error_message`, `processed_event_keys`) |

All 12 tables enable Row Level Security (RLS). Anonymous clients have zero table access; server routes use the service-role client strictly on the backend and authenticate operators via `requireOpsOperator()`.

---

## 6. Retry, Rate-Limiting & Idempotency Strategy

1. **Per-Key Token Bucket Limiter:** Throttles outbound TMS calls under `30 req/min` per key and honors `429 Retry-After`.
2. **Bounded Exponential Backoff + Jitter:** Retries network errors, timeouts, and `5xx` responses; never retries `401`, `404`, `409`, or `422`.
3. **Stable Idempotency Keys:** Deterministic SHA-256 of `{conversation_id}:{awb}:{action}:{canonical_payload}` persisted in `tms_writebacks` *before* sending HTTP POST.
4. **Lost-Response Verification:** On timeout, socket drop, or `5xx` during a write: query `GET /v1/shipments/{awb}`, inspect state & timeline, mark `verified` without replaying if committed, or retry with the **exact same `Idempotency-Key`** if absent.

---

## 7. Security Architecture

- **Secret isolation:** `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TMS_API_KEY`, `CRON_SECRET`, and `TWILIO_*` remain strictly server-side.
- **PII protection:** Phones, emails, and stored addresses are masked before Gemini prompts, logs, `/chat` DTOs, and CSV exports.
- **Auth & RBAC:** `requireOpsOperator()` protects `/api/ops/*` (conversations, timeline, start-chat, brands, analytics export), `/api/tms/sync`, and `/api/voice/trigger`. Brand updates require `role = 'admin'`.
- **Webhook verification:** Twilio webhooks verify `X-Twilio-Signature` (HMAC-SHA1) and deduplicate repeated callbacks via `processed_event_keys`.

---

## 8. Deployment Architecture

- **Web & API:** Vercel (Next.js 15 App Router, Node.js runtime for API routes).
- **Database & Auth:** Supabase PostgreSQL + Supabase Auth (variable fonts `Bricolage Grotesque`, `Plus Jakarta Sans`, `IBM Plex Mono` bundled via `next/font/google`).
- **Cron:** `vercel.json` runs `GET /api/cron/reminders` daily (`0 4 * * *` UTC / `09:30 IST`) for Hobby-plan compatibility (`CRON_SECRET`-protected for external 15-minute schedulers).
- **Voice Webhooks:** `POST /api/voice/trigger` derives callback URLs dynamically from the deployment origin (`new URL(request.url).origin`), and `TwilioVoiceProvider` gracefully falls back to minimal `Calls.json` parameters on Twilio trial accounts.

---

## 9. Engineering Trade-offs

| Decision | Trade-off Chosen | Rationale |
|---|---|---|
| **Deterministic state machine + Gemini JSON NLU** vs autonomous tool-calling LLM | More upfront state modeling, zero rogue mutations | Logistics writes (re-attempts, RTO, opt-outs) penalize mistakes; strict confirmation + validation wins. |
| **Raw REST `fetch` for Gemini, TMS & Twilio** vs heavy SDKs | Slightly more boilerplate, zero opaque magic | Exact control over timeouts, `Idempotency-Key`, `RetryInfo` backoff, PII redaction, and token accounting. |
| **In-memory eval session registry** vs persisting evaluator `tms_api_key` | Multi-turn eval expects warm instance | Avoids storing arbitrary evaluator tenant secrets in PostgreSQL. |
| **Polling + webhook receiver** vs webhook-only | Minor sync latency | Webhooks can drop events; paginated polling guarantees completeness. |
| **Paginated `fetchAllRows()`** vs default PostgREST `.select()` | Slightly more round-trips past 1,000 rows | Ensures dashboard & analytics never silently truncate at 1,000 rows. |
| **WhatsApp-style web chat** vs live Meta WhatsApp BSP | Pilot channel rather than live WA Business API | Avoids multi-week Meta template approval during a 5-day build while keeping a clean adapter boundary. |
| **Vercel Hobby daily cron** vs 15-min Vercel Pro cron | Slower automatic reminders on free tier | Keeps deployment free and zero-blocker while remaining triggerable externally every 15 minutes. |

---

## 10. Verified Evaluation Summary

- **Live 300-row Gemini eval (`gemini-3.1-flash-lite`):** `300/300` (`100.0%`) outcome/intent/field/TMS accuracy, `15/15` opt-outs, `0` incorrect actions, `0` unsupported promises, `92.7%` (`278/300`) strict single-script regex, **`627,710` input / `63,576` output tokens → `₹29.1693` total (`₹0.1594` / rescued shipment across 183 rescues)**.
- **Unit & integration suite (`npm test`):** `70/70` passed (14 suites).
- **Build & static checks:** `npm run typecheck` (`0` errors), `npm run lint` (`0` errors, `0` warnings), `npm run build` (`34` routes clean).
- **Live Twilio call check:** Placed real outbound call (`CA3fd840cf19e28a3644842858c674f875`, `error_message: null`) to a Twilio-verified number after trial parameter fallback.
