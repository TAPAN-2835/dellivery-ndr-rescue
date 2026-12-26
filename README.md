# Dellivery NDR Rescue

AI-powered multilingual Non-Delivery Report (NDR) rescue platform for Dellivery's Cash-on-Delivery (COD) operations. Engages customers in English, Hindi (Devanagari), Hinglish, and Tamil script via a WhatsApp-style web chat, validates requested updates against Dellivery's TMS, executes idempotent write-backs with lost-response verification, and provides an enterprise Operations Console with human takeover, outbound voice fallback, per-brand configuration, and verified financial-impact analytics.

---

## Architecture Overview

```text
TMS (GET /v1/ndr + webhooks)
   → DelliveryTmsClient (≤ 30 req/min limiter, retries, Idempotency-Key, read-back verify)
   → NdrConversationOrchestrator (deterministic state machine + Gemini 3.1 Flash-Lite JSON NLU + Zod + Safety)
   → Customer Chat (/chat, /chat/[id]) & Eval API (/api/eval/*)
   → Verified TMS write-backs + Supabase PostgreSQL (12 tables + RLS)
   → Operations Console (/dashboard, /shipments, /conversations, /operations, /voice, /analytics, /settings)
```

See [ARCHITECTURE.md](ARCHITECTURE.md), [docs/discovery.md](docs/discovery.md), [docs/data-dictionary.md](docs/data-dictionary.md), [docs/evaluation-report.md](docs/evaluation-report.md), [docs/final-audit.md](docs/final-audit.md), and [docs/bonus-audit.md](docs/bonus-audit.md).

---

## Verified Highlights

- **300 / 300 live Gemini evaluation (`gemini-3.1-flash-lite`):** **`100.0%`** outcome, intent, structured-field, and TMS action accuracy across `en` (`94/94`), `hinglish` (`88/88`), `hi` (`69/69`), and `ta` (`49/49`), **`15/15`** opt-out compliance, **`0`** incorrect actions, **`0`** unsupported promises, **`~₹0.1594` estimated AI cost per rescued shipment** (raw output in [docs/eval-live-results.json](docs/eval-live-results.json)).
- **70 / 70 automated tests passing** across 14 suites (`npm test`): TMS resilience, orchestrator workflows, native scripts, pincode serviceability, voice fallback, brand policies, analytics, ops console, chat DTOs, eval contracts, and 10-point safety & reliability.
- **Clean production build:** Next.js 15 builds **34 static & dynamic routes** with `0` TypeScript errors and `0` ESLint errors/warnings.
- **Live external integrations verified:** Supabase PostgreSQL (`2,001` shipments, `10` brands), Dellivery TMS Sandbox (`GET /v1/ndr`, `GET /v1/pincodes/{pin}`, idempotent write-back replay), Gemini `3.1-flash-lite`, and live Twilio outbound call initiation.

---

## Key Features

- **Resilient TMS Integration (`src/lib/tms/`):** Per-API-key rate limiter (`≤ 30 req/min`), exponential backoff + jitter on `500/502/503/504`, `429 Retry-After` pauses, pagination, canonical SHA-256 `Idempotency-Key`, persistent write-back ledger, and read-back verification on lost write responses.
- **Controlled Multilingual AI Agent (`src/lib/agent/`):** Deterministic state machine with Gemini structured JSON understanding (`en`, `hi` Devanagari, `hinglish`, `ta` Tamil script), confirm-before-write, IST date validation (`today..+3d`, no Sundays), pincode serviceability verification, exact 1-reminder cap, and controlled tools: `scheduleReattempt`, `validatePincode`, `updateAddress`, `convertToPrepaid`, `confirmRTO`, `optOutCustomer`.
- **Safety & Privacy (`src/lib/safety/`):** Phone/email/stored-address masking before Gemini prompts & logs, untrusted-input isolation, false-positive-safe `STOP` opt-out (`CONV009`/`CONV061` safe), polite abuse closure with zero TMS writes, and deterministic no-promise guardrails (no refunds/discounts/free delivery).
- **Customer Chat (`/chat`, `/chat/[id]`):** WhatsApp-inspired interface sharing the exact same orchestrator as the evaluator routes. Lookup by **AWB or UUID**, clickable list of active PII-free conversations, typing indicators, delivery checks, retry, and verified action badges.
- **Operations Console (`/dashboard`, `/shipments`, `/conversations`, `/operations`, `/voice`, `/analytics`, `/settings`, `/settings/brands`, `/login`):**
  - **Light & dark themes** (Porcelain & Forest / Deep Moss & Graphite) with `Bricolage Grotesque`, `Plus Jakarta Sans`, and `IBM Plex Mono`.
  - **Paginated Supabase aggregation** (`src/lib/db/pagination.ts`) overcoming PostgREST's 1,000-row cap.
  - **Interactive visualizations** via Recharts + selective ReactBits components (`PillNav`, `Grainient`, `Noise`, `MaskedHeading`, `ScrollExpand`, `ScrollStack`, `MagicBento`, `SpotlightCard`, `Magnet`, `Counter`, `AnimatedList`, `Stepper`, `StatusMark`, `AgentRelay`, `ActivityRibbon`, `SignalOrb`, `GlareHover`).
  - **Human takeover & RBAC:** Three-column inbox with operator takeover/release, audit timeline, shipment inspector drawer, and write-back ledger.
- **Outbound Voice Fallback (`src/lib/voice/`, `/voice`, `/api/voice/*`):** Twilio Programmable Voice adapter with multilingual TwiML `<Gather>`, HMAC-SHA1 webhook verification, trial-account parameter fallback, idempotent call-job ledger, UI trigger panel, and strict eligibility (`STOP`, resolved/RTO, `reminder_count >= 1`, `REMINDER_SENT` / non-responsive `ESCALATED_OPS`, brand flag, `09:00–20:00 IST`).
- **Background Reminders (`vercel.json`, `/api/cron/reminders`):** Daily Hobby-compatible Vercel Cron (`0 4 * * *` UTC / `09:30 IST`); also callable on a tighter cadence via external schedulers using `Authorization: Bearer $CRON_SECRET`.
- **Evaluation Harness (`eval/run-eval.ts`):** Evaluates all 300 `pilot pack/sample_conversations.jsonl` conversations with `--rpm` pacing, checkpointing, and `--resume` support.

---

## Tech Stack

- **Frontend:** Next.js 15 (App Router), React 19, TypeScript (`strict`, `noUncheckedIndexedAccess`), Tailwind CSS v4, Radix UI, Framer Motion, GSAP (`ScrollTrigger`), Recharts, ReactBits (`@react-bits`), `lucide-react`, `@hugeicons/react`
- **Database & Auth:** Supabase PostgreSQL with Row Level Security (`@supabase/ssr`, `@supabase/supabase-js`)
- **AI & Voice:** Google Gemini REST API (`gemini-3.1-flash-lite` default, configurable via `GEMINI_MODEL`), Twilio Programmable Voice REST API
- **Validation & Testing:** Zod, Node built-in test runner (`tsx --test`)
- **Hosting:** Vercel + Vercel Cron

---

## Feature Completion Status

| Requirement | Status | Verification |
|---|---|---|
| **M1** Discovery note (`docs/discovery.md`, ≤ 2 pages) | Complete | 73 lines / ~1,016 words |
| **M2** TMS client (retries, limiter, pagination, idempotency) | Complete | Live `npm run verify:tms` + 8 unit tests |
| **M3** Multilingual conversation agent & state machine | Complete | **300/300** live Gemini eval (`gemini-3.1-flash-lite`) |
| **M4** Write-back & per-shipment timeline | Complete | Live sandbox replay & read-back verified |
| **M5** Ops console (filters, metrics, takeover, timeline) | Complete | Live Supabase DB + paginated queries + auth-gated APIs |
| **M6** Safety (PII masking, no promises, `STOP` opt-out) | Complete | 10/10 safety tests + 15/15 live opt-out + 0 false promises |
| **G1** Eval harness + ₹ cost tracker | Complete | **300/300 live run (`₹0.1594`/rescue)** |
| **G2** Brand configs (`brand_configs` + `/settings/brands`) | Complete | Extended schema, admin RBAC APIs, live preview, audit log |
| **Bonus 1** Native Hindi & Tamil script support | Complete | Script detector, 69/69 `hi`, 49/49 `ta`, 92.7% strict script regex |
| **Bonus 2** Pincode serviceability validation | Complete | Live `GET /v1/pincodes/{pin}`, TTL cache, fail-closed timeout |
| **Bonus 3** Outbound voice call fallback | Complete | Live Twilio call initiated (`CA3fd840…`), trigger UI & ledger |
| **Bonus 4** Brand-specific AI agent config | Complete | Wired into eval, chat, and ops start-chat; safety rules immutable |
| **Bonus 5** Advanced analytics & cost reporting | Complete | `/analytics`: 14 KPIs, Recharts, ActivityRibbon, 4 PII-safe CSV exports |
| **Eval Endpoints** (`POST /api/eval/*`) | Complete | Exact contracts, gated by `ENABLE_EVAL_ENDPOINTS=true` |

---

## Local Setup

```bash
npm install
cp .env.example .env.local
```

### Environment Variables

See [.env.example](.env.example):

| Variable | Required | Purpose |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes (DB/Auth) | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes (DB/Auth) | Public anon key (RLS-scoped) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes (Server) | Server-only admin key (never exposed to browser) |
| `GEMINI_API_KEY` | Yes (Live AI) | Google Gemini API key |
| `GEMINI_MODEL` | Optional | Defaults to `gemini-3.1-flash-lite` |
| `TMS_BASE_URL` | Optional | Defaults to `https://d2fx6o52qv8n2b.cloudfront.net` |
| `TMS_API_KEY` | Yes (Sync/Chat) | Default Dellivery TMS tenant API key |
| `ENABLE_EVAL_ENDPOINTS` | Evaluator | Must be `true` to enable `/api/eval/*` (default `false`) |
| `APP_ENCRYPTION_KEY` | Recommended | Min 16 chars; salt for phone hashing |
| `CRON_SECRET` | Recommended | Bearer token protecting `/api/cron/reminders` |
| `TWILIO_ACCOUNT_SID` | Bonus 3 | Twilio Account SID for live outbound voice |
| `TWILIO_AUTH_TOKEN` | Bonus 3 | Twilio Auth Token (REST + webhook HMAC validation) |
| `TWILIO_PHONE_NUMBER` | Bonus 3 | Twilio caller number in E.164 format |

### Database Setup & Dataset Import

1. Apply all 3 SQL migrations in order in Supabase SQL Editor or via `supabase db push`:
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

A scoped non-admin **Reviewer Demo Account** is pre-provisioned on the live deployment and surfaced on `/login` for quick evaluation of human takeover, inbox, and shipment inspection:

| Role | Email | Password |
|---|---|---|
| `operator` (demo reviewer) | `reviewer@dellivery.example` | `DelliveryOps2026!` |

For full `admin` setup (brand configs, TMS sync, your own instance):
1. Create an operator user in **Supabase Dashboard → Authentication → Users** (email + password, email confirmed).
2. Insert a matching active row in `public.ops_users`:
   ```sql
   insert into public.ops_users (auth_user_id, email, full_name, role, is_active)
   values ('<auth-user-uuid>', 'ops@example.com', 'Ops Lead', 'admin', true);
   ```
3. Update **Supabase → Authentication → URL Configuration → Site URL** to your deployed Vercel URL.
4. Sign in at `/login`.

---

## Automated Evaluator Endpoints

Enabled only when `ENABLE_EVAL_ENDPOINTS=true` (otherwise return `404`):

1. **`POST /api/eval/conversations`**
   - Request: `{ "awb": "...", "tms_api_key": "..." }`
   - Response: `{ "conversation_id": "...", "messages": [{ "text": "..." }] }`
2. **`POST /api/eval/conversations/{id}/messages`**
   - Request: `{ "text": "..." }`
   - Response: `{ "messages": [{ "text": "..." }] }` (runs synchronously through validation and verified TMS write-back)

---

## Verification Commands

```bash
npm run dev          # Local development server
npm test             # 70 unit, safety, TMS, ops, chat, bonus & contract tests
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint check
npm run build        # Production Next.js build (34 routes)
npm run verify:tms   # Live probe against Dellivery TMS sandbox
npm run eval         # 300-row eval harness (supports --limit, --rpm, --resume, --output)
```

---

## Known Limitations

- **Vercel serverless state:** In-memory TMS rate-limit counters and the eval-session `tms_api_key` registry reset across serverless cold starts (a shared Redis/Upstash store is recommended before high-concurrency multi-region rollout).
- **Vercel Hobby cron cadence:** `vercel.json` schedules `/api/cron/reminders` daily (`0 4 * * *` UTC / `09:30 IST`) for Hobby plan compatibility. For 15-minute reminders, invoke the endpoint from an external cron using `Authorization: Bearer $CRON_SECRET`.
- **Twilio trial restrictions:** Trial accounts can only call verified phone numbers and automatically fall back to minimal Twilio `Calls.json` parameters.
- **Script regex sub-metric:** In the live 300-row eval, `278/300` (`92.7%`) matched the strict single-script regex on the final turn (mixed/short confirmations accounted for the remaining `22`), though `300/300` achieved the exact gold outcome and TMS action.
- **Pilot pack folder name:** Folder on disk is `pilot pack/` (scripts resolve both `pilot pack/` and `pilot-pack/`).

---

## AI Usage Log

- **Development assistance:** Used Antigravity (Gemini) for pilot-pack analysis, live TMS sandbox schema probing, architecture/discovery drafting, Next.js + TypeScript implementation, UI design overhaul & ReactBits integration, automated test authoring, and debugging.
- **Runtime AI:** Uses Google Gemini (`gemini-3.1-flash-lite` via REST with `RetryInfo` backoff and pacing) strictly for structured NLU extraction (`responseMimeType: "application/json"`). All state transitions, validations, safety blocks, opt-outs, and TMS write-backs run deterministically in TypeScript.
- **Human verification:** Live TMS sandbox reads/writes, live Supabase schema & paginated queries, live 300/300 Gemini evaluation, live Twilio outbound call initiation, `typecheck`, `lint`, `npm test` (`70/70`), and clean production `next build` (`34` routes) were executed and verified directly.
