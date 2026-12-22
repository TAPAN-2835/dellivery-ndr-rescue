# Dellivery NDR Rescue

AI-powered multilingual Non-Delivery Report (NDR) rescue platform for Dellivery's Cash-on-Delivery (COD) operations. Engages customers in English, Hindi, Hinglish, and Tamil via a WhatsApp-style web chat, validates requested updates against Dellivery's TMS, executes idempotent write-backs with lost-response verification, and provides an enterprise Operations Console with human takeover and full event timelines.

## Architecture Overview

```text
TMS (GET /v1/ndr + webhooks)
   → DelliveryTmsClient (28 req/min limiter, retries, Idempotency-Key, read-back verification)
   → NdrConversationOrchestrator (deterministic state machine + Gemini JSON NLU + Zod + Safety)
   → Customer Chat (/chat/[id]) & Eval API (/api/eval/*)
   → Verified TMS write-backs + Supabase PostgreSQL (10 tables + RLS)
   → Operations Console (/dashboard, /shipments, /conversations, /settings)
```

See [ARCHITECTURE.md](ARCHITECTURE.md), [docs/discovery.md](docs/discovery.md), [docs/data-dictionary.md](docs/data-dictionary.md), and [docs/evaluation-report.md](docs/evaluation-report.md).

## Key Features

- **Resilient TMS Integration (`src/lib/tms/`):** Per-API-key token limiter (≤ 30 req/min), exponential backoff + jitter on `500/502/503/504`, `429 Retry-After` pauses, pagination, canonical SHA-256 `Idempotency-Key`, persistent write-back ledger, and read-back verification on lost write responses.
- **Controlled Multilingual AI Agent (`src/lib/agent/`):** Deterministic state machine with Gemini structured JSON understanding (`en`, `hi` Devanagari, `hinglish`, `ta` Tamil script), confirm-before-write, IST date validation (`today..+3d`, no Sundays), pincode serviceability verification, exact 1-reminder cap, and controlled tools (`scheduleReattempt`, `validatePincode`, `updateAddress`, `convertToPrepaid`, `confirmRTO`, `optOutCustomer`).
- **Safety & Privacy (`src/lib/safety/`):** Phone/email/stored-address masking before Gemini prompts & logs, untrusted-input isolation, false-positive-safe `STOP` opt-out (`CONV009`/`CONV061` safe), polite abuse closure with zero TMS writes, and deterministic no-promise guardrails (no refunds/discounts/free delivery).
- **Customer Chat (`/chat`, `/chat/[id]`):** Mobile-first WhatsApp-inspired interface sharing the exact same orchestrator as the evaluator routes, with typing indicators, delivery checks, error retry, duplicate-send protection, and verified action badges.
- **Operations Console (`/dashboard`, `/shipments`, `/conversations`, `/settings`, `/login`):** 8 live KPI cards computed from PostgreSQL (including RTO count), 6-filter shipments table with start-chat & timeline links, three-column Intercom-style inbox with operator takeover/release, write-back ledger, and vertical per-shipment audit timeline.
- **Background Reminders (`vercel.json`, `/api/cron/reminders`):** Atomic single-reminder sender & no-reply escalation cron job (`CRON_SECRET`-protected).
- **Evaluation Harness (`eval/run-eval.ts`):** Evaluates all 300 `pilot pack/sample_conversations.jsonl` scenarios with per-language/per-reason breakdowns and Gemini token INR cost tracking.

## Tech Stack

- **App:** Next.js 15 (App Router), React 19, TypeScript (`strict`), Tailwind CSS v4, `lucide-react`
- **Database & Auth:** Supabase PostgreSQL with Row Level Security (`@supabase/ssr`, `@supabase/supabase-js`)
- **AI:** Google Gemini REST API (`gemini-2.5-flash` configurable via `GEMINI_MODEL`)
- **Validation:** Zod
- **Tests:** Node built-in test runner (`tsx --test`)
- **Hosting:** Vercel + Vercel Cron

## Feature Completion Status

| Requirement | Status | Notes |
|---|---|---|
| M1 Discovery note (`docs/discovery.md`, ≤ 2 pages) | Complete | 73 lines / ~1,016 words |
| M2 TMS client (retries, limiter, pagination, idempotency) | Complete & live-verified | Verified live via `npm run verify:tms` + 8 unit tests |
| M3 Multilingual conversation agent & state machine | Complete (offline-tested) | Live Gemini eval awaits `GEMINI_API_KEY` |
| M4 Write-back & per-shipment timeline | Complete | Verified live against sandbox tenant |
| M5 Ops console (filters, metrics, takeover, timeline) | Complete | Live DB queries require Supabase credentials |
| M6 Safety (PII masking, no promises, `STOP` opt-out) | Complete | 10/10 safety tests + 300/300 offline audit |
| G1 Eval harness + ₹ cost tracker | Complete | Offline 300/300 ran; live run awaits `GEMINI_API_KEY` |
| G2 Brand configs (`brand_configs` + `/settings/brands`) | Complete | Extended schema, admin RBAC APIs, live preview, audit log |
| Bonus 1 (Native Hindi & Tamil script support) | Complete | Script detector, natural follow-ups, 300/300 offline consistency |
| Bonus 2 (Pincode serviceability validation) | Complete & live-verified | `GET /v1/pincodes/{pin}`, TTL cache, fail-closed timeout handling |
| Bonus 3 (Outbound voice call fallback) | Implemented (unconfigured) | Twilio adapter + TwiML + webhooks; returns `503` without creds |
| Bonus 5 (Advanced analytics & cost reporting) | Complete | `/analytics` (14 KPIs, 8 charts, 4 PII-safe CSV exports) |
| Eval endpoints (`POST /api/eval/*`) | Complete | Exact contracts, gated by `ENABLE_EVAL_ENDPOINTS=true` |

## Local Setup

```bash
npm install
cp .env.example .env.local
```

### Environment Variables

See [.env.example](.env.example):

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | For DB/Auth | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | For DB/Auth | Public anon key (RLS-scoped) |
| `SUPABASE_SERVICE_ROLE_KEY` | For DB writes | Server-only admin key (never exposed to browser) |
| `GEMINI_API_KEY` | For live AI | Google Gemini API key |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-2.5-flash` |
| `TMS_BASE_URL` | Optional | Defaults to `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | For sync/chat | Default Dellivery TMS tenant API key |
| `ENABLE_EVAL_ENDPOINTS` | Evaluator | Must be `true` to enable `/api/eval/*` (default `false`) |
| `APP_ENCRYPTION_KEY` | Recommended | Min 16 chars; salt for phone hashing |
| `CRON_SECRET` | Recommended | Bearer token protecting `/api/cron/reminders` |

### Database Setup & Dataset Import

1. Apply all 3 SQL migrations in order in the Supabase SQL Editor or via `supabase db push`:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_voice_calls.sql`
   - `supabase/migrations/0003_brand_configs_extended.sql`
2. Validate the pilot pack dataset (no DB needed):
   ```bash
   npm run import:ndr -- --dry-run
   ```
3. Import all 2,000 NDR events idempotently:
   ```bash
   npm run import:ndr
   ```

### Operator Account Setup (Test Login)

No hardcoded passwords are checked into the repo. To enable human takeover and manual replies in `/conversations`:
1. In **Supabase Dashboard → Authentication → Users**, create an operator account (email + password).
2. Insert a matching active row in `public.ops_users`:
   ```sql
   insert into public.ops_users (auth_user_id, email, full_name, role, is_active)
   values ('<auth-user-uuid>', 'ops@example.com', 'Ops Lead', 'admin', true);
   ```
3. Sign in at `/login`.

## Automated Evaluator Endpoints

Enabled only when `ENABLE_EVAL_ENDPOINTS=true` (otherwise return `404`):

1. **`POST /api/eval/conversations`**
   - Request: `{ "awb": "...", "tms_api_key": "..." }`
   - Response: `{ "conversation_id": "...", "messages": [{ "text": "..." }] }`
2. **`POST /api/eval/conversations/{id}/messages`**
   - Request: `{ "text": "..." }`
   - Response: `{ "messages": [{ "text": "..." }] }` (runs synchronously through validation and verified TMS write-back)

## Verification Commands

```bash
npm run dev          # Local development server
npm test             # All unit, safety, TMS, ops, chat & contract tests
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint check
npm run build        # Production Next.js build
npm run verify:tms   # Live probe against Dellivery TMS sandbox
npm run eval         # 300-row eval harness (offline audit unless GEMINI_API_KEY set)
```

## Known Limitations

- `.env.local` with Supabase and Gemini keys is not provisioned inside this local workspace; live database reads/writes and live Gemini NLU accuracy require configuring those keys before deploying.
- In-memory rate-limit counters and eval-session tenant keys reset across serverless cold starts on Vercel (the TMS client still enforces `429 Retry-After` pauses globally within each instance).
- `pilot pack/` folder on disk contains a space (scripts auto-resolve both `pilot pack/` and `pilot-pack/`).
- Outbound voice calling (bonus) and inline `brand_configs` editing UI are not implemented.

## AI Usage Log

- **Development assistance:** Used Antigravity (Gemini) for dataset analysis, live TMS sandbox schema probing, architecture/docs drafting, Next.js + TypeScript implementation across Phases 1–8, and automated test authoring.
- **Runtime AI:** Designed for Google Gemini (`gemini-2.5-flash` via REST) solely for structured NLU extraction (`responseMimeType: "application/json"`); all state transitions, validations, safety blocks, and TMS mutations are executed deterministically in TypeScript.
- **Human verification:** Live TMS sandbox reads/writes were executed directly and verified against real sandbox API responses; all unit tests, offline 300-row dataset audits, type checks, lint checks, and production builds were executed and verified locally.
