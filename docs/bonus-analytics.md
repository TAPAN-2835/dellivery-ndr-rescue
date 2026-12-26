# Bonus 5 — Advanced NDR Analytics & Rescue-Cost Reporting

## Overview

Adds dedicated BI & financial impact reporting at **`/analytics`** (preserving the existing `/dashboard` components untouched), backed by a single pure aggregation engine ([`src/lib/analytics/engine.ts`](file:///c:/Users/Tapan/Desktop/ai%20open/src/lib/analytics/engine.ts)) and compact server-side Supabase queries ([`src/lib/db/analytics-queries.ts`](file:///c:/Users/Tapan/Desktop/ai%20open/src/lib/db/analytics-queries.ts)) — never loading message bodies into the browser.

## KPI Formulas & Denominators

| KPI | Formula / Rule |
|---|---|
| **Total NDR shipments** | Unique filtered AWBs |
| **Contacted customers** | Conversations with `first_outbound_at != null` |
| **Responded customers** | Contacted with inbound customer reply |
| **Rescued shipments (verified)** | Unique AWBs with a **`tms_writebacks.status = 'verified'`** row for `reattempt`, `address_update`, or `prepaid` (pending/failed writes are **never** counted) |
| **Confirmed RTO shipments** | `tms_status = 'RTO_CONFIRMED'` |
| **Unresolved shipments** | `Total - Rescued - Confirmed RTO` |
| **Rescue %** | `Verified Rescued / Contacted` |
| **First-contact resolution %** | `Verified Rescued with reminder_count = 0 / Contacted` |
| **Avg / Median resolution time** | Mean & median of `resolved_at - first_outbound_at` (minutes) |
| **Re-attempt success rate** | `Verified reattempt & DELIVERED / Verified reattempt` |
| **Customer response rate** | `Responded / Contacted` |
| **Human takeover rate** | `control_mode = 'human' / Total conversations` |
| **Reminder response rate** | `Resolved after reminder / Conversations with reminder_count >= 1` |
| **Voice conversion rate** | `reattempt_interest + prepaid_interest / Initiated voice jobs` |

## Estimated Financial Impact Assumptions (Disclosed)

- **Estimated RTO cost per shipment:** Defaults to **₹175** (midpoint of client brief's **₹150–₹200** range), configurable on `/analytics` via `rtoCost`.
- **Estimated voice call cost:** Defaults to **₹2.50/call**, configurable via `voiceCost`.
- **Estimated RTO cost avoided:** `Confirmed rescued shipments × configured RTO cost/shipment`.
- **Estimated AI spend:** Sum of `conversations.estimated_cost_inr` recorded from actual Gemini token usage (`$0.30/1M` in, `$2.50/1M` out, `₹84/USD`).
- **Estimated net savings:** `Est. RTO cost avoided − (Est. AI spend + Est. voice spend)`.
- **Labeling:** Explicitly marked **"Estimated Financial Impact (Not Audited Actuals)"** everywhere in UI and CSV exports.

## Visualizations & PII-Safe CSV Exports

- **8 visualizations:** NDR volume trend, Daily rescue trend, AI cost trend, Est. RTO cost avoided trend, Recovery outcome distribution, Rescue performance by brand, Performance by language, Performance by NDR reason.
- **4 auth-protected CSV exports** (`GET /api/ops/analytics/export?type=outcomes|recovery|brands|costs`): protected by `requireOpsOperator()`, formula-injection escaped, phone numbers masked (`98******10`), raw street addresses excluded.
