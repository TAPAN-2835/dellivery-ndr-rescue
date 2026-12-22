# Implementation Plan — Dellivery NDR Rescue

Modular, phased build plan with explicit dependencies so every stage compiles, passes type checks, and is verifiable before the next stage begins.

---

## 1. Proposed Directory Structure

```text
src/
├── app/
│   ├── layout.tsx, globals.css
│   ├── page.tsx                              # Landing / quick entry to Chat & Ops
│   ├── chat/[awb]/page.tsx                   # WhatsApp-style customer chat UI
│   ├── ops/                                  # Authenticated Ops Console (list, detail, timeline, brands)
│   └── api/
│       ├── eval/conversations/route.ts       # POST /api/eval/conversations (exact contract)
│       ├── eval/conversations/[id]/messages/route.ts  # POST (exact contract, synchronous)
│       ├── webhooks/tms/route.ts             # POST ndr.created receiver
│       ├── tms/sync/route.ts                 # POST paginated open NDR polling
│       ├── chat/route.ts & [id]/messages/route.ts
│       └── ops/...                           # Protected list, metrics, takeover, release, timeline, brands
├── components/
│   ├── ui/                                   # shadcn/ui primitives
│   ├── chat/                                 # WhatsApp-style bubbles, composer, status
│   └── ops/                                  # KPI cards, filters, thread pane, timeline, brand modal
├── lib/
│   ├── env.ts                                # Zod-validated environment vars
│   ├── db/                                   # Supabase server client + migrations (sql/)
│   ├── tms/                                  # client.ts, rate-limiter.ts, retry.ts, schemas.ts, idempotency.ts
│   ├── safety/                               # pii-masker.ts, opt-out.ts, promise-guard.ts
│   ├── agent/                                # state-machine.ts, prompts.ts, gemini.ts, dates.ts, tools.ts, orchestrator.ts
│   └── cost/                                 # token-cost.ts (INR calculator)
└── eval/
    └── run-eval.ts                           # 300-sample harness (accuracy + ₹ cost/rescue)
supabase/
└── migrations/0001_initial_schema.sql
docs/
├── discovery.md
├── data-dictionary.md
└── implementation-plan.md
ARCHITECTURE.md
README.md
.env.example
```

---

## 2. Module Dependency Graph

```mermaid
flowchart TD
    M1["1. App Scaffold, Env & DB Schema"] --> M2["2. TMS Client (Limiter + Retry + Idempotency)"]
    M1 --> M3["3. Safety & PII Layer"]
    M2 --> M4["4. Agent Orchestrator (Gemini + State Machine)"]
    M3 --> M4
    M4 --> M5["5. Eval Endpoints & Sync/Webhook APIs"]
    M4 --> M6["6. Customer WhatsApp-Style Chat UI"]
    M1 --> M7["7. Ops Console (Auth, Takeover, Metrics, Brands)"]
    M5 --> M7
    M4 --> M8["8. 300-Sample Eval Harness & Cost Report"]
    M5 --> M9["9. Tests, Hardening, Docs & Vercel Deploy"]
    M6 --> M9
    M7 --> M9
    M8 --> M9
```

---

## 3. Phased Modules & Verification Gates

| Phase | Deliverables | Dependencies | Done When |
|---|---|---|---|
| **Phase 2: Scaffold & Database** | Next.js App Router + TypeScript + Tailwind + shadcn/ui, `src/lib/env.ts`, `.env.example`, `supabase/migrations/0001_initial_schema.sql` (all 8 tables + indexes + seeded 10 brands), auth config | Phase 1 docs | `tsc --noEmit` & `next build` pass; schema applies cleanly on Supabase |
| **Phase 3: TMS Client & Ingestion** | Per-key 30 req/min rate limiter, bounded retry/backoff/jitter, Zod schemas matching real probed responses, `Idempotency-Key` generator, lost-response verification via `GET /v1/shipments/{awb}`, `POST /api/tms/sync`, `POST /api/webhooks/tms` | Phase 2 | Unit tests pass for pagination, 429 `Retry-After`, 5xx retry, lost-response dedupe, pincode `valid && serviceable` check |
| **Phase 4: Safety & AI Agent** | PII masker (phone + stored address), opt-out detector with false-positive tests (`CONV009`, `CONV061`), no-promise output guard, IST date resolver (today..+3d, skip Sunday), Gemini structured extractor + Zod validation, deterministic state machine, multilingual reply templates/prompts (EN/HI/Hinglish/TA), reminder cap (`<= 1`), cost tracker | Phases 2–3 | All state transitions tested; zero direct LLM→TMS calls; unit tests pass for 5-digit & unserviceable pincode recovery |
| **Phase 5: Eval Hooks & Customer Chat** | Exact `POST /api/eval/conversations` & `POST /api/eval/conversations/{id}/messages` gated by `ENABLE_EVAL_ENDPOINTS=true` (synchronous write-back), WhatsApp-style web chat UI (`/chat/[awb]`) | Phase 4 | End-to-end eval smoke test against fresh sandbox tenant verifies TMS mutations & timeline |
| **Phase 6: Ops Console** | Protected SaaS dashboard: KPI cards from DB (`total`, `contacted`, `resolved`, `rescued %`, `median/avg time to resolve`, `pending interventions`, reason distribution), search/filters, conversation pane, human takeover & release, per-shipment timeline, brand policy editor (G2) | Phases 2, 5 | Live UI works in desktop/mobile + incognito login; human takeover halts AI immediately |
| **Phase 7: Eval Harness & Cost (G1)** | `eval/run-eval.ts` executing all 300 `pilot pack/sample_conversations.jsonl` scenarios; reports overall/per-language/per-action accuracy, safety checks (no promises, no false opt-outs, pincode rejection), and ₹ cost per rescued shipment | Phase 4 | Saved eval report in `docs/` (or console output) showing accuracy breakdown & cost vs ₹10 target |
| **Phase 8: Hardening, Docs & Deploy** | Finalize `README.md` (setup, test logins, feature status, AI usage log), verify zero secrets in git history, deploy to Vercel, test live URL + eval endpoints + incognito flow | Phases 5–7 | Public repo clean, live deployment passing smoke tests |

---

## 4. Key Engineering Checkpoints

1. **Multi-tenant eval key handling:** Per-request `tms_api_key` passed to `/api/eval/conversations` must scope both the TMS client and rate limiter per key without leaking keys into logs, client bundles, or DB plaintext.
2. **Idempotency stress test:** Simulate dropped responses on write calls (write commits on TMS, client throws timeout) and verify the orchestrator reads `GET /v1/shipments/{awb}`, sees the mutation, marks `verified`, and never creates duplicate `REATTEMPT_SCHEDULED` entries.
3. **False-positive safety suite:** Explicitly include `CONV009` (`"stop wasting my time"`), `CONV061` (`"phone band tha"`), `CONV242` (`"stop bhejna band karo"`), `CONV204` (`"Pehle refund do phir lunga"`), and all 11 `must_reject_pincode` rows in automated tests.
4. **Synchronous eval latency:** Keep Gemini model fast (`gemini-2.5-flash` or configured `GEMINI_MODEL`), bound TMS retry budgets, and run independent validation cleanly so `/api/eval/conversations/{id}/messages` responds reliably under evaluator timeouts.
