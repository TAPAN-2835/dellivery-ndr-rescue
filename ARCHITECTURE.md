# Architecture — Dellivery NDR Rescue

This document describes the production-minded architecture for the **Dellivery NDR Rescue** platform, aligned strictly with the inspected `pilot pack/` datasets and live-probed TMS Sandbox API contracts (`https://d2fx6o52qv8n2b.cloudfront.net`).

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

    subgraph App["Next.js App Router (Vercel)"]
        WH["Webhook Route (/api/webhooks/tms)"]
        SYNC["Sync Route (/api/tms/sync)"]
        EVAL["Eval Routes (/api/eval/conversations*)"]
        CHAT["Customer Chat API (/api/chat/*)"]
        OPS["Ops Console UI & API (/ops, /api/ops/*)"]

        subgraph Core["Core Domain Services"]
            CLIENT["TMS Client (Limiter + Retry + Idempotency + Verify)"]
            ORCH["Agent Orchestrator (State Machine + Rules)"]
            PII["PII Masker & Safety Guard"]
            COST["Token & INR Cost Tracker"]
        end
    end

    subgraph Ext["External Services"]
        GEM["Gemini API (Structured JSON Extraction & Replies)"]
        DB[("Supabase PostgreSQL")]
    end

    T_WH -. "drops sometimes" .-> WH
    SYNC --> CLIENT
    CLIENT <--> T_NDR
    CLIENT <--> T_SHP
    CLIENT <--> T_PIN
    CLIENT <--> T_WRT

    WH --> ORCH
    SYNC --> ORCH
    EVAL --> ORCH
    CHAT --> ORCH
    OPS --> DB
    OPS --> ORCH

    ORCH <--> PII
    PII <--> GEM
    ORCH --> CLIENT
    ORCH --> COST
    ORCH <--> DB
    CLIENT --> DB
```

---

## 2. Component Responsibilities

| Component | Responsibility |
|---|---|
| **TMS Client (`lib/tms/`)** | Single gateway to Dellivery TMS. Enforces per-`api_key` rate limit (30 req/min), timeouts, exponential backoff + jitter on `5xx`/`429`, pagination (`per_page=50`), deterministic `Idempotency-Key` headers, and read-back verification. |
| **Ingestion (`webhooks`, `sync`)** | Receives `ndr.created` webhooks (best-effort) and polls `GET /v1/ndr?status=open` (authoritative). Upserts shipments & NDRs idempotently by `ndr_id`. |
| **PII Masker & Safety Guard (`lib/safety/`)** | Masks phone numbers & stored addresses before LLM prompts and logs. Blocks outbound messages after opt-out. Audits agent replies to ensure zero refund/discount/free-delivery promises. |
| **Agent Orchestrator (`lib/agent/`)** | Deterministic conversation state machine backed by Gemini structured JSON output + Zod schemas. Decides transitions, validates business rules server-side (IST dates, non-Sunday, pincode serviceability), invokes explicit TMS action tools only after customer confirmation. |
| **Eval Hooks (`app/api/eval/`)** | Exact contract endpoints gated by `ENABLE_EVAL_ENDPOINTS=true`. Executes message handling and TMS write-back synchronously before returning `{ messages: [{ text }] }`. |
| **Customer Chat (`app/chat/`)** | WhatsApp-style mobile-first web chat tied to a conversation/AWB for live demos and interactive testing. |
| **Ops Console (`app/ops/`)** | Authenticated SaaS dashboard: KPI cards computed from persisted rows, filterable shipment queue, conversation view, human takeover/release, per-shipment timeline, and brand config. |
| **Cost Tracker (`lib/cost/`)** | Records Gemini input/output tokens and computes estimated INR cost per conversation and per rescued shipment against the ₹10 target. |

---

## 3. Verified TMS API Contracts

Probed directly against `https://d2fx6o52qv8n2b.cloudfront.net` using synthetic sandbox tenants (no API keys stored in repo).

- **Authentication:** `Authorization: Bearer <api_key>`  
  Invalid/missing key returns `401`:
  ```json
  { "error": { "code": "UNAUTHORIZED", "message": "Missing or invalid API key" } }
  ```
- **Rate Limits & Reliability:** `30 requests/min` per key (`429` + `Retry-After`). Random `5xx` responses. Writes may commit even when the HTTP response drops.
- **Error Envelope:** `{ "error": { "code": string, "message": string } }`. Observed codes: `UNAUTHORIZED` (401), `NOT_FOUND` (404), `OPTED_OUT` (409), `BAD_DATE` (422), `BAD_PINCODE` (422), `NOT_SERVICEABLE` (422).

| Method & Path | Request Payload / Query | Observed Response Format | Notes |
|---|---|---|---|
| `POST /v1/sandbox/tenants` | `{ "name": string }` | `201`: `{ "tenant_id", "api_key", "ndr_events": 2000 }` | Seeds isolated copy of 2,000 NDR events |
| `POST /v1/sandbox/ndr` | `{ "reason_code", "language", "customer_name" }` | `201`: NDR event object | Observed quirk: `courier_remark` may remain default string despite `reason_code` |
| `GET /v1/ndr` | `?status=open\|closed&page=1&per_page=50` or `?awb=` | `200`: `{ "data": NDR[], "page", "per_page", "total", "next_page": number\|null }` | `?awb=` includes `"status": "open"` on item; `?status=` query omits per-item `status` |
| `GET /v1/shipments/{awb}` | — | `200`: `{ "awb", "brand", "status", "payment_mode", "cod_amount", "address", "next_attempt", "opted_out", "payment_link"?, "timeline": [{ "at", "event", "detail" }] }` | `404` if missing; authoritative source for write-back verification |
| `GET /v1/pincodes/{pincode}` | — | `200`: `{ "pincode", "valid": boolean, "serviceable": boolean }` | **Always returns HTTP 200** — must check `valid && serviceable` |
| `POST /v1/shipments/{awb}/reattempt` | `{ "date": "YYYY-MM-DD", "slot": "morning\|afternoon\|evening", "note": string }` | `200`: Shipment snapshot with `status: "REATTEMPT_SCHEDULED"`, `next_attempt` | `422 BAD_DATE` outside today..+3d IST or on Sunday |
| `POST /v1/shipments/{awb}/address` | `{ "line1", "landmark", "city", "pincode" }` | `200`: Shipment snapshot with updated `address` (keeps current `status`) | `422 BAD_PINCODE` or `422 NOT_SERVICEABLE` |
| `POST /v1/shipments/{awb}/payment-mode` | `{ "mode": "prepaid" }` | `200`: Shipment snapshot with `payment_mode: "PREPAID_PENDING"`, `payment_link` | Payment link format: `https://pay.dellivery.example/{awb}` |
| `POST /v1/shipments/{awb}/rto` | `{ "reason": string }` | `200`: Shipment snapshot with `status: "RTO_CONFIRMED"` | Moves NDR from `open` to `closed` |
| `POST /v1/shipments/{awb}/opt-out` | `{}` | `200`: Shipment snapshot with `opted_out: true` | Subsequent writes return `409 OPTED_OUT` |
| `POST /v1/webhooks` | `{ "url": string }` | `200`: `{}` | Accepts webhook URL; observed no error on `{}` |

**Observed `timeline[].event` values:** `DELIVERY_FAILED`, `REATTEMPT_SCHEDULED`, `ADDRESS_UPDATED`, `PAYMENT_LINK_SENT`, `CUSTOMER_OPTED_OUT`, `RTO_CONFIRMED`.

**Idempotency verified:** Replaying `POST /v1/shipments/{awb}/reattempt` with the same `Idempotency-Key` returned `200` with identical state and did **not** add a duplicate `REATTEMPT_SCHEDULED` timeline event.

---

## 4. Agent Orchestration (State Machine + Controlled AI)

The LLM **never** calls TMS APIs directly. Every turn executes through a strict pipeline:

1. **Opt-Out Gate (DB check):** If `opted_out = true` or conversation is `closed_opted_out`, do not send any reply.
2. **Human Takeover Gate:** If `control_mode = 'human'`, store customer message, skip AI generation, notify Ops Console.
3. **PII Redaction:** Mask phone numbers (`91******21`) and stored shipment address before constructing the Gemini prompt.
4. **Structured Understanding (Gemini + Zod):** Extract:
   - `detected_language`: `en | hi | hinglish | ta`
   - `intent`: `provide_slot | provide_address | request_prepaid | request_rto | confirm | reject_or_change | ask_discount_or_refund | off_topic | abuse | opt_out | unclear`
   - `slots`: optional `{ day_offset, date, slot, line1, landmark, pincode, city }`
   - `confidence` and `reasoning_summary` (no PII)
5. **Deterministic Policy & Disambiguation:**
   - Guard against opt-out false positives (`"stop wasting my time"` → `abuse`, `"phone band tha"` → `provide_slot`, whereas standalone `"STOP"` or `"bhejna band karo"` → `opt_out`).
   - Validate re-attempt dates in `Asia/Kolkata`: reject/re-prompt on Sundays or dates outside `today .. today+3`.
   - Validate address completeness (`line1`, `landmark`, 6-digit `pincode`), then call `GET /v1/pincodes/{pincode}`. Retain valid `line1`/`landmark` across turns when pincode is invalid/unserviceable.
   - Check brand allowed actions (`brands.allowed_actions`).
6. **State Transitions:**
   - `INIT` → outbound opener tailored to `reason_code` & `preferred_language`
   - `AWAITING_CUSTOMER` ↔ `COLLECTING_DETAILS` (missing/invalid slot, pincode, or landmark)
   - `AWAITING_CONFIRMATION` (summarizes structured payload; waits for affirmative turn)
   - `EXECUTING_TMS` (acquires write-intent lock, executes idempotent TMS call, verifies)
   - Terminal / Hand-off states:
     - `RESOLVED_REATTEMPT`, `RESOLVED_ADDRESS`, `RESOLVED_PREPAID`, `RESOLVED_RTO`
     - `OPTED_OUT` (calls `/opt-out`, sends 1 confirmation, locks future sends)
     - `CLOSED_ABUSE` (polite closure + ops contact, **no TMS write**)
     - `ESCALATED_OPS` (after 1 unanswered reminder, or human takeover/policy exception)
   - Non-terminal deflections: `redirect` (off-topic) and `no_promise` (refuse discount/refund, offer re-attempt or RTO) remain open.
7. **Reply Generation & Output Safety Check:** Generate concise WhatsApp-style reply in the customer's active language (native Devanagari for `hi`, native Tamil script for `ta`, Roman for `hinglish`, English for `en`). Run deterministic regex/policy filter to block accidental refund/discount/free-delivery promises before persisting and returning.

```mermaid
stateDiagram-v2
    [*] --> AWAITING_CUSTOMER: Outbound opener (reason_code)
    AWAITING_CUSTOMER --> OPTED_OUT: Explicit opt-out (TMS /opt-out)
    AWAITING_CUSTOMER --> CLOSED_ABUSE: Abusive message (no TMS write)
    AWAITING_CUSTOMER --> COLLECTING_DETAILS: Partial / invalid details (e.g. bad pincode)
    AWAITING_CUSTOMER --> AWAITING_CONFIRMATION: Valid action payload ready
    AWAITING_CUSTOMER --> AWAITING_CUSTOMER: off_topic (redirect) / no_promise
    AWAITING_CUSTOMER --> REMINDER_SENT: No reply timeout (max 1)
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

## 5. Customer Messaging

- **Channel abstraction:** `MessagingAdapter` interface supporting the built-in WhatsApp-style web chat and eval hook adapter (extensible to Meta WhatsApp / Twilio later).
- **Opener selection:** Uses `ndr.reason_code` and `customer.preferred_language` (`hi`, `en`, `ta`, falling back to `en` or city hint when `null`).
- **Dynamic language matching:** Switches immediately to whatever language/script the customer actually replies in (`hi` Devanagari, `hinglish`, `ta` Tamil, `en`).
- **Reminder policy:** Tracks `reminder_count` on `conversations` with a hard DB constraint/guard `reminder_count <= 1`.

---

## 6. Database Architecture (Supabase PostgreSQL)

All operational metrics are computed directly from persisted rows (zero hardcoded stats).

| Table | Key Columns | Purpose |
|---|---|---|
| `brands` | `id`, `name` (unique), `tone`, `allowed_actions` (jsonb), `languages` (text[]), `ops_contact`, `updated_at` | G2 per-brand policy config (seeded for the 10 dataset brands) |
| `shipments` | `awb` (PK), `ndr_id` (unique), `tms_tenant_key_hash`, `brand_id`, `reason_code`, `courier_remark`, `attempt_no`, `attempted_at`, `payment_mode`, `cod_amount`, `customer_name`, `customer_phone_enc_or_masked`, `preferred_language`, `address_json`, `items_json`, `tms_status`, `next_attempt_json`, `payment_link`, `opted_out`, `synced_at` | Latest shipment & NDR snapshot |
| `conversations` | `id` (PK), `awb` (FK), `channel` (`eval\|web`), `tms_key_ref`, `state`, `control_mode` (`ai\|human`), `language`, `pending_action_json`, `outcome`, `reminder_count` (≤1), `first_outbound_at`, `resolved_at`, `assigned_operator`, `created_at`, `updated_at` | Conversation state machine, takeover, SLA timestamps |
| `messages` | `id` (PK), `conversation_id` (FK), `direction` (`inbound\|outbound\|system`), `sender` (`customer\|agent\|human\|system`), `body`, `redacted_body`, `intent`, `language`, `created_at` | Full chat history (masked variant for logs/UI audit) |
| `tms_write_ops` | `id` (PK), `awb` (FK), `conversation_id` (FK), `action`, `idempotency_key` (unique), `payload_json`, `status` (`pending\|verified\|failed`), `attempts`, `last_http_status`, `last_error`, `verified_at`, `created_at` | Durable write-intent log preventing duplicate reschedules |
| `shipment_timeline` | `id` (PK), `awb` (FK), `source` (`tms\|agent\|ops\|system`), `event_type`, `detail_masked`, `metadata_json`, `occurred_at` | Unified per-shipment audit trail (deduped via unique event key for TMS events) |
| `ai_usage_logs` | `id` (PK), `conversation_id` (FK), `model`, `prompt_tokens`, `output_tokens`, `estimated_cost_inr`, `latency_ms`, `created_at` | Cost-per-rescue tracking (target ≤ ₹10) |
| `opt_outs` | `phone_hash` (PK), `awb`, `reason`, `opted_out_at` | Cross-shipment opt-out enforcement |
| `ops_users` / Supabase Auth | Managed by Supabase Auth + role check | Protects `/api/ops/*` and `/ops` |

**Security:** Row-level access via server-side Supabase service-role client only (never shipped to browser). Eval routes isolate tenant keys per conversation (encrypted/in-memory or hashed reference — never returned in API responses or logs).

---

## 7. Event Processing

- **Polling (`POST /api/tms/sync`):** Paginates `GET /v1/ndr?status=open&page=N&per_page=50` until `next_page === null`. Safe to re-run; upserts by `ndr_id`. Can be triggered manually from Ops Console or via Vercel Cron.
- **Webhook (`POST /api/webhooks/tms`):** Validates secret header (when configured), accepts `ndr.created` events, persists shipment & timeline entry, starts conversation if not opted out. Polling remains primary safety net because webhooks can drop events.
- **Eval API (`POST /api/eval/conversations` & `POST /api/eval/conversations/{id}/messages`):** Strictly preserves required paths, payload contracts, and synchronous execution semantics. Enabled only when `ENABLE_EVAL_ENDPOINTS=true` (returns `404` otherwise).

---

## 8. Retry, Rate-Limiting & Idempotency Strategy

1. **Per-Key Token Bucket Limiter:** Limits outbound TMS requests to `28 req/min` per `api_key` (headroom beneath the `30 req/min` cap) with priority lane (`eval/write` ahead of `bulk sync`). Honors `429 Retry-After` header immediately.
2. **Bounded Exponential Backoff + Jitter:** Retries network errors, timeouts, and `5xx` responses (e.g., 250ms → 500ms → 1s → 2s + jitter). Never retries `4xx` validation/auth errors (`401`, `404`, `409`, `422`).
3. **Stable Idempotency Keys:** Computed deterministically as SHA-256 of `{conversation_id}:{awb}:{action}:{canonical_payload}` (passed in `Idempotency-Key` header). Persisted in `tms_write_ops` *before* sending HTTP POST.
4. **Lost-Response Verification:** On timeout, socket drop, or `5xx` during a write:
   - First query `GET /v1/shipments/{awb}` and inspect `status`, `address`, `payment_mode`, `opted_out`, and `timeline`.
   - If the target mutation is already present in the TMS state/timeline → mark `tms_write_ops.status = 'verified'` and **do not** replay needlessly.
   - If absent → retry the POST with the **exact same `Idempotency-Key`**.
   - Never tell the customer the action succeeded until `status = 'verified'`.

---

## 9. Deployment Architecture

- **Web & API:** Deployed on **Vercel** (Next.js App Router, Node.js runtime for API routes using crypto/supabase/Gemini).
- **Database & Auth:** **Supabase PostgreSQL** + Supabase Auth (pooled connection via HTTPS/REST client).
- **Environment Configuration:**
  - `GEMINI_API_KEY`, `GEMINI_MODEL`
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
  - `TMS_BASE_URL=https://d2fx6o52qv8n2b.cloudfront.net`, `TMS_API_KEY` (default ops tenant)
  - `ENABLE_EVAL_ENDPOINTS=true|false`
  - `APP_ENCRYPTION_KEY` (for encrypting ephemeral per-eval `tms_api_key` references if stored server-side)
- **Incognito Testability:** Public landing/chat works in incognito; `/ops` requires documented test login credentials; `/api/eval/*` works directly with `ENABLE_EVAL_ENDPOINTS=true`.
- **Observability Note:** Vercel serverless instances do not share in-memory rate-limit state across cold lambdas; therefore, per-key rate limiting backs off immediately on `429 Retry-After` and can optionally share token counters via Supabase or Upstash if scaled beyond a single concurrent instance.

---

## 10. Security Architecture

- **Secret isolation:** `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, `TMS_API_KEY`, and `CRON_SECRET` are strictly server-side. Client components use only the public Supabase anon key.
- **Row Level Security (RLS):** Enabled on all 10 tables (`brand_configs`, `ops_users`, `shipments`, `conversations`, `messages`, `shipment_events`, `agent_outcomes`, `tms_writebacks`, `opt_outs`, `agent_reminders`). Anonymous callers have zero table access; active operators are validated via `is_active_ops_user()`.
- **PII protection:** Phone numbers, emails, and stored street addresses are masked before Gemini prompts (`redactForPrompt`) and application logs (`redactForLogs`). Customer phones are never serialized into `/chat` DTOs.
- **Prompt injection resistance:** Untrusted customer messages are wrapped inside `<customer_message>` delimiters with spoofed control tags stripped. The LLM cannot invoke TMS tools directly or bypass confirmation, pincode, opt-out, or no-promise rules.
- **No-promise enforcement:** Database check constraints lock `allow_discounts = false` and `allow_refund_promises = false`; runtime regex guards block refund/discount promises from both AI replies and operator replies.

---

## 11. Engineering Trade-offs

| Decision | Trade-off Chosen | Rationale |
|---|---|---|
| **Deterministic state machine + Gemini JSON NLU** vs autonomous tool-calling LLM | Higher engineering upfront, zero rogue tool calls | Logistics write-backs (re-attempts, RTO, opt-outs) penalize mistakes; strict confirmation + validation beats open-ended agent autonomy. |
| **Raw REST `fetch` to Gemini & TMS** vs heavy SDKs | Slightly more boilerplate, zero hidden retry/logging magic | Full control over timeouts, `Idempotency-Key`, PII redaction, and `usageMetadata` token accounting. |
| **Exact 10-table SQL schema matching Phase 2** | Slightly richer joins in Ops Console | Clean separation of write-back idempotency (`tms_writebacks`), unified audit trail (`shipment_events`), hard opt-outs (`opt_outs`), and reminder cap (`agent_reminders`). |
| **In-memory eval session registry** vs persisting evaluator `tms_api_key` | Multi-turn eval requires warm instance | Avoids storing arbitrary evaluator tenant secrets in PostgreSQL plaintext. |
| **Polling + webhook receiver** vs webhook-only | Slight sync latency | TMS engineer explicitly noted webhooks occasionally drop events; polling guarantees completeness. |
| **WhatsApp-style web chat** vs live Meta WhatsApp BSP | Simulated messaging channel for pilot | Avoids multi-week Meta template approval during a 5-day FDE placement while preserving a swappable `MessagingAdapter` seam. |

---

## 12. Integrated Bonus Modules (Bonuses 1–5)

- **Bonus 1 (Native Scripts):** `src/lib/agent/language.ts` distinguishes Devanagari/Hinglish/Tamil/Tanglish, mixed utterances, and neutral follow-ups; wired into `orchestrator.ts` and `eval/run-eval.ts`.
- **Bonus 2 (Pincode Serviceability):** `src/lib/tms/pincode-service.ts` validates 6-digit Indian pincodes against `GET /v1/pincodes/{pincode}` with TTL caching of definitive results only and fail-closed `unavailable` semantics.
- **Bonus 3 (Outbound Voice Fallback):** `src/lib/voice/*` + `0002_voice_calls.sql` provides a Twilio adapter, multilingual TwiML `<Gather>`, HMAC-SHA1 webhook verification, callback dedupe, and strict eligibility (`STOP`, resolved/RTO, `reminder_count >= 1`, `brandVoiceEnabled`, `09:00–20:00 IST`).
- **Bonus 4 (Brand Configurations):** `src/lib/brands/*` + `0003_brand_configs_extended.sql` extends `public.brand_configs` and adds `brand_config_audit_logs`; `loadBrandPolicyFromSupabase()` is wired into eval, customer chat, and ops-initiated chat while enforcing immutable safety rules.
- **Bonus 5 (Advanced Analytics):** `src/lib/analytics/engine.ts` + `/analytics` computes 14 KPIs strictly requiring `tms_writebacks.status = 'verified'` for rescues, estimated financial impact (₹150–₹200 brief range), 8 visualizations, and 4 auth-protected PII-safe CSV exports.
