# Discovery Note — Dellivery NDR Rescue Pilot

**Prepared by:** Forward Deployed Engineer  
**Sponsor:** Ritu Malhotra, Head of Last-Mile Operations, Dellivery  
**Scope:** 5-day pilot placement · D2C Cash-on-Delivery (COD) NDR recovery

---

## 1. Business Problem

Dellivery fulfills orders for **2,000 D2C brands**. Roughly **18% of COD shipments** fail on the first delivery attempt, generating a Non-Delivery Report (NDR). Dellivery's 40-person NDR desk in Gurugram works from spreadsheets and manually calls customers, reaching only **~35%**—often after couriers have already marked shipments for Return to Origin (RTO). Each RTO costs brands **₹150–₹200** in two-way freight, driving merchant churn.

---

## 2. Users & Stakeholders

| Stakeholder | Role | Primary Need |
|---|---|---|
| **Ritu Malhotra** (Head of Last-Mile Ops) | Sponsor | Reduce RTO rate, track cost/rescue (target ≤ ₹10), inspect ops KPIs |
| **Fatima** (NDR Desk Lead, 40-person team) | Ops manager | Real-time inbox, human takeover on stuck/escalated/abusive threads |
| **Karan** (TMS Engineer) | System owner | Safe integration within 30 req/min, retries, strict idempotency |
| **D2C Brands** (2,000 merchants) | Customers | Lower RTOs, zero unauthorized refunds/discounts/free-delivery promises |
| **Legal / Compliance** | Gatekeeper | No phone numbers or addresses in third-party AI logs; strict `STOP` opt-out |
| **End Customers** | Recipients | Fast, polite WhatsApp-style resolution in EN / Hindi / Hinglish / Tamil |

---

## 3. Existing vs. Proposed Workflow

**Today (Manual):** Courier logs failed attempt → NDR lands in TMS → exported to spreadsheet → Gurugram desk calls manually during business hours → ~35% reached (many too late) → manual TMS update → couriers sometimes receive duplicate reschedules.

**Proposed (Automated):**
1. **Ingest:** Poll `GET /v1/ndr?status=open` (50/page) alongside `POST /v1/webhooks` (`ndr.created`), since webhooks occasionally drop events.
2. **Engage (<30 min):** Launch a WhatsApp-style chat in the customer's language (tailored opener per `reason_code`), using `preferred_language` when present and adapting dynamically to the customer's script.
3. **Resolve:** Controlled AI state machine (Gemini NLU + Zod + deterministic rules) handles scheduling (today to +3 days IST, no Sundays; morning/afternoon/evening), address correction (house no. + landmark + `GET /v1/pincodes/{pincode}` check), COD→prepaid link, confirmed RTO, abuse closure, off-topic redirect, no-promise refusal, and `STOP` opt-out.
4. **Confirm & Write Back:** Summarize details and require customer confirmation before calling idempotent TMS write endpoints (`Idempotency-Key` + post-timeout verification via `GET /v1/shipments/{awb}`).
5. **Follow Up & Escalate:** If no reply, send **exactly 1 reminder**, then route to the Ops Console human queue.
6. **Operate:** Live console displays conversations, metrics, per-shipment timelines, and instant human takeover/release.

---

## 4. Success Metrics

| Metric | Baseline | Target (4-Week Pilot) | Measurement |
|---|---|---|---|
| **RTO rate (pilot brands)** | 31% | **< 24%** | Closed RTOs / total pilot COD shipments |
| **Re-attempt success rate** | — | **> 70%** | Delivered on rescheduled attempt / re-attempts |
| **Median time to resolve** | Delayed (hours/days) | **< 2 hours** | `resolved_at - attempted_at` |
| **First-contact SLA** | ~35% reached manually | **100% within 30 min** | `first_outbound_at - attempted_at` |
| **AI cost per rescued shipment** | Manual desk cost | **≤ ₹10** | Token + infra cost / rescued shipments |
| **Double-booked re-attempts** | Occasional | **0** | Duplicate `REATTEMPT_SCHEDULED` events |

---

## 5. Scope & Non-Scope

**In Scope (5-day pilot):**
- TMS client (per-key rate limiter 30 req/min, retries/backoff, pagination, idempotency, verification).
- Polling sync + webhook receiver + unified shipment timeline.
- Multilingual AI agent (EN, HI Devanagari, Hinglish, TA Tamil script) + web WhatsApp-style chat.
- Eval API endpoints (`/api/eval/conversations`, `/api/eval/conversations/{id}/messages`) gated by `ENABLE_EVAL_ENDPOINTS=true`.
- Ops Console (filters, metrics, live chat, human takeover/release, brand config defaults).
- Safety controls (PII masking, no-promise guardrails, `STOP` opt-out) + 300-sample eval harness & ₹ cost tracker.

**Non-Scope (Deferred):**
- Live Meta WhatsApp Business API template approval / BSP billing (replaced by WhatsApp-style web chat for pilot).
- Payment gateway checkout hosting (TMS sends the prepaid link).
- Automated refund processing, discount issuance, or courier route optimization.
- Multi-region HA, warehouse/RTO reverse-pickup tracking, and native outbound voice dialing (bonus candidate only).

---

## 6. Operational Assumptions

- Sandbox data mirrors production field semantics (`ndr_events.jsonl` has 2,000 COD events across 10 brands and 10 cities; 300 sample conversations cover 5 brands and 4 languages).
- `reason_code` is the authoritative failure trigger (in the sandbox, `POST /v1/sandbox/ndr` can emit mismatched `courier_remark` strings).
- Delivery slots follow IST (`Asia/Kolkata`) calendar dates, excluding Sundays.
- Customer confirmation is mandatory before every state-mutating TMS write (`reattempt`, `address`, `payment-mode`, `rto`).

---

## 7. Technical & Customer Safety Risks

| Risk | Mitigation |
|---|---|
| **TMS 5xx, 429, dropped write responses** | Centralized per-key 30 req/min limiter (`Retry-After`), exponential backoff + jitter, stable `Idempotency-Key`, read-back verification via `GET /v1/shipments/{awb}` |
| **Duplicate courier reschedules** | Deterministic idempotency keys + DB write-intent lock before calling TMS |
| **Opt-out false positives vs missed `STOP`** | Exact/explicit opt-out intent rules (distinguish `"stop wasting my time"` and `"phone band tha"` from `"STOP"` / `"bhejna band karo"`); hard DB block once opted out |
| **Unauthorized promises (discounts/refunds)** | Prompt + deterministic output policy filter blocking discount/refund commitments; escalate edge requests to ops |
| **PII leakage to AI/logs** | Mask phone numbers and stored addresses before LLM prompts and strip PII from all application logs |
| **Abuse handling** | Polite single closure, offer ops contact, **zero TMS write-backs** (do not mark RTO or opt-out) |
| **Invalid/unserviceable pincodes** | Always verify via `GET /v1/pincodes/{pincode}` and check `valid && serviceable` (endpoint returns HTTP 200 even when false) |

---

## 8. Rollout Strategy

1. **Day 1–3 (Shadow & Sandbox Eval):** Validate TMS reliability, run 300-sample eval harness, verify cost ≤ ₹10/rescue, stress-test idempotency against simulated lost responses.
2. **Week 1 (Pilot Cohort — 10% of NDRs, 2–3 brands):** Live ops review of every escalated/failed thread, monitor opt-out accuracy, zero duplicate re-attempts, median resolution time, and false-promise rate (target: 0%).
3. **Week 2–4 (Ramp 25% → 100% of pilot brands):** Track RTO delta vs 31% baseline, re-attempt success vs 70% target, and desk workload shift from dialing to exception handling.
