# Known Limitations & Remaining Blockers

Documented honestly as of Phase 9 QA audit:

## External Configuration Blockers (Required Before Live Evaluator Run)

1. **`GEMINI_API_KEY` not configured in this workspace:**
   - Live Gemini NLU extraction, real end-to-end multilingual accuracy on unseen phrasing, and measured token INR cost could not be executed here.
   - Action: Set `GEMINI_API_KEY` (and optional `GEMINI_MODEL=gemini-2.5-flash`) in `.env.local` and Vercel environment variables, then run `npm run eval -- --output docs/eval-live-results.json`.
2. **Supabase project not provisioned in this workspace:**
   - Database migrations (`supabase/migrations/0001_initial_schema.sql`), 2,000-row dataset import (`npm run import:ndr`), operator Auth sign-in (`/login`), persistent timelines, and human takeover were validated via unit tests, SQL inspection, and builds — not yet against a live PostgreSQL instance.
   - Action: Create Supabase project, apply migration, create operator in Auth + `public.ops_users`, set env vars, and run `npm run import:ndr`.
3. **Git repository & Vercel deployment not yet published:**
   - Workspace is not initialized as a git repository and has no live Vercel URL yet.
   - Action: Run `git init`, commit (confirm `.env.local` is ignored), push to a public GitHub repo, and deploy to Vercel with `ENABLE_EVAL_ENDPOINTS=true` during evaluation.

## Architectural & Operational Trade-offs

1. **In-memory eval session registry (`eval-registry.ts`):** Keeps per-request evaluator `tms_api_key` values out of PostgreSQL plaintext, but means multi-turn eval conversations assume requests hit a warm serverless instance (or Supabase persistence + encrypted key ref when scaled).
2. **In-memory per-key rate limiter (`sharedTmsRateLimiter`):** Caps each runtime instance at `28 req/min` per key; concurrent cold lambdas on Vercel rely on the reactive `429 Retry-After` pause if sharing the same key. Upgrade path: Upstash Redis or Supabase counter table.
3. **Webhook secret verification:** `POST /api/webhooks/tms` accepts `ndr.created` payloads because the sandbox docs do not define a signing secret header; polling (`POST /api/tms/sync`) remains the authoritative ingestion path.
4. **Partial G2 feature:** `brand_configs` table is seeded for all 10 brands and displayed read-only on `/settings`; inline editing UI is deferred.
5. **Bonus outbound voice call:** Not implemented (outside core pilot scope).
6. **Dataset directory naming:** The original folder on disk is `pilot pack/` (with a space). Scripts auto-check both `pilot pack/` and `pilot-pack/`.
7. **Deterministic `customer_turns` in `sample_conversations.jsonl`:** `no_reply` and `redirect`/`no_promise` rely on heuristic guards plus Gemini classification. Unseen paraphrases in hidden evaluator conversations depend on live Gemini performance (must be verified once `GEMINI_API_KEY` is added).
