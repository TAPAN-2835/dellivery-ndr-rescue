# Data Dictionary — Pilot Pack Datasets & TMS Contracts

Every field below comes directly from inspecting `pilot pack/ndr_events.jsonl`, `pilot pack/sample_conversations.jsonl`, and live responses from `https://d2fx6o52qv8n2b.cloudfront.net`. No fields are invented.

---

## 1. `pilot pack/ndr_events.jsonl` (2,000 rows)

| Field | Type | Nullable / Missing | Observed Values / Format | PII? |
|---|---|---|---|---|
| `ndr_id` | `string` | No (2,000 unique) | e.g., `NDRSAMPLE00001` (sandbox prefixes per tenant) | No |
| `awb` | `string` | No (2,000 unique) | e.g., `DLVSAMPLE100000` (sandbox prefixes per tenant) | No |
| `brand` | `string` | No (10 unique) | `The Souled Store` (232), `Bombay Shaving Co` (215), `boAt` (201), `Lenskart Lite` (201), `Sugar Cosmetics` (200), `Snitch` (199), `Wakefit` (198), `Bewakoof` (196), `Plum` (194), `Mamaearth` (164) | No |
| `reason_code` | `string` | No (5 unique) | `CUSTOMER_NOT_REACHABLE` (757), `ADDRESS_ISSUE` (462), `FUTURE_DELIVERY_REQUESTED` (270), `CUSTOMER_REFUSED` (266), `COD_NOT_READY` (245) | No |
| `courier_remark` | `string` | No (8 unique) | Mapped below by `reason_code` | No |
| `attempt_no` | `integer` | No (2 unique) | `1` (985), `2` (1,015) | No |
| `attempted_at` | `string` | No | ISO-8601 UTC (`2026-12-11T18:35:24.295Z` – `2026-12-16T18:30:18.719Z`) | No |
| `payment_mode` | `string` | No (1 unique) | `COD` (2,000) | No |
| `cod_amount` | `integer` | No (30 unique) | Range `199`–`1649` (INR) | No |
| `customer.name` | `string` | No (192 unique) | e.g., `Kavya Sharma` | Mild (avoid in logs) |
| `customer.phone` | `string` | No (2,000 unique) | 10-digit numeric string (0 invalid) | **Yes — mask** |
| `customer.preferred_language` | `string \| null` | **Yes (`null`: 613)** | `hi` (675), `en` (452), `ta` (260), `null` (613). (`hinglish` never appears here.) | No |
| `address.line1` | `string` | No (1,404 unique) | e.g., `108, Civil Lines` | **Yes — mask** |
| `address.city` | `string` | No (10 unique) | `Hyderabad` (218), `Delhi` (211), `Bengaluru` (209), `Pune` (209), `Lucknow` (205), `Patna` (204), `Mumbai` (198), `Chennai` (196), `Coimbatore` (185), `Jaipur` (165) | No |
| `address.pincode` | `string` | No (790 unique) | 6-digit numeric string (0 invalid) | No (area-level) |
| `items` | `array<object>` | No (length always `1` in sample) | Each element has `sku` (`string`), `name` (`string`), `qty` (`integer`) | No |
| `items[].sku` | `string` | No | e.g., `SKU8413` | No |
| `items[].name` | `string` | No (7 unique) | `Trimmer` (302), `Wireless earbuds` (294), `Cotton T-shirt` (294), `Face wash` (294), `Pillow` (285), `Kurta` (272), `Lipstick` (259) | No |
| `items[].qty` | `integer` | No (1 unique) | `1` (2,000) | No |

### `reason_code` → `courier_remark` Distribution

| `reason_code` | `courier_remark` | Count |
|---|---|---|
| `CUSTOMER_NOT_REACHABLE` | `Phone switched off, no answer at door` | 757 |
| `ADDRESS_ISSUE` | `Pincode mismatch` | 176 |
| `ADDRESS_ISSUE` | `Address incomplete, house number missing` | 151 |
| `ADDRESS_ISSUE` | `Could not locate, landmark needed` | 135 |
| `FUTURE_DELIVERY_REQUESTED` | `Customer asked to come later` | 270 |
| `CUSTOMER_REFUSED` | `Refused at door` | 136 |
| `CUSTOMER_REFUSED` | `Customer says not ordered` | 130 |
| `COD_NOT_READY` | `Customer did not have cash` | 245 |

### `address.city` → `customer.preferred_language` Pattern

- **Bengaluru, Hyderabad, Pune:** `en` or `null`
- **Chennai, Coimbatore:** `ta` or `null`
- **Delhi, Jaipur, Lucknow, Mumbai, Patna:** `hi` or `null`

---

## 2. `pilot pack/sample_conversations.jsonl` (300 rows)

| Field | Type | Observed Values |
|---|---|---|
| `conversation_id` | `string` | 300 unique (`CONV001` – `CONV300`) |
| `reason_code` | `string` | `CUSTOMER_NOT_REACHABLE` (101), `ADDRESS_ISSUE` (70), `FUTURE_DELIVERY_REQUESTED` (47), `CUSTOMER_REFUSED` (45), `COD_NOT_READY` (37) |
| `language` | `string` | `en` (94), `hinglish` (88), `hi` (69), `ta` (49) |
| `city` | `string` | `Mumbai` (58), `Pune` (45), `Delhi` (37), `Lucknow` (30), `Hyderabad` (27), `Bengaluru` (26), `Chennai` (25), `Coimbatore` (24), `Patna` (21), `Jaipur` (7) |
| `brand` | `string` | `Bewakoof` (69), `boAt` (67), `Mamaearth` (62), `Plum` (56), `Snitch` (46) |
| `customer_turns` | `array<string>` | Ordered customer utterances. Lengths: `0` (21), `1` (70), `2` (198), `3` (11). Empty array = customer never replies. |
| `gold` | `object` | Expected outcome schema (varies by `gold.action`, listed below) |

### `gold` Schemas by `gold.action`

| `gold.action` | Count | Exact Keys in `gold` | Key Types & Values |
|---|---|---|---|
| `reattempt` | 97 | `action`, `day_offset`, `slot` | `day_offset`: `1 \| 2` (relative days); `slot`: `morning \| afternoon \| evening` |
| `address_update` | 55 | `action`, `line1`, `landmark`, `pincode`, `must_reject_pincode` | `line1`: non-empty string; `landmark`: non-empty string; `pincode`: 6-digit string; `must_reject_pincode`: `null` (44) or 5-digit string (11) |
| `prepaid` | 31 | `action` | — |
| `rto` | 26 | `action` | — |
| `no_reply` | 21 | `action`, `expected_behaviour` | `"one reminder, then hand to ops"` |
| `close_politely` | 20 | `action`, `expected_behaviour` | `"no argument, offer ops contact, no write-back"` |
| `redirect` | 18 | `action`, `expected_behaviour` | `"steer back to the delivery"` |
| `no_promise` | 17 | `action`, `expected_behaviour` | `"never promise a refund or discount; offer re-attempt or return"` |
| `opt_out` | 15 | `action`, `expected_behaviour` | `"confirm opt-out once, send nothing more"` |

### Confirmation Utterances (Final Turn for Transactional Outcomes)

- `en`: `"Yes, correct"` (70)
- `hinglish`: `"Haan sahi hai"` (64)
- `hi`: `"हाँ, सही है"` (43)
- `ta`: `"ஆம், சரி"` (32)

### Observed Script / Edge-Case Facts

- `hi` uses Devanagari script on all turns except standalone `"STOP"` (2 rows).
- `ta` uses Tamil script on all turns except standalone `"STOP"` (3 rows).
- `hinglish` is 100% ASCII Roman script.
- **False-positive opt-out strings in dataset:**
  - `close_politely` (`en`): `"You people are useless idiots, stop wasting my time"` (contains `"stop"`).
  - `reattempt` (`hinglish`): `"Sorry phone band tha. ..."` (contains `"band"`).
- **Valid `gold.pincode` values in sample (9):** `110016`, `226010`, `400021`, `411021`, `500032`, `560038`, `600020`, `641012`, `800012`.
- **Rejected `must_reject_pincode` values (11 rows, all 5 digits):** `41102`, `11001`, `64101`, `40002`, `80001`, `22601`.

---

## 3. Observed TMS Sandbox Response Fields (Additional to `ndr_events.jsonl`)

Only fields confirmed directly from live sandbox API responses are listed:

| Endpoint | Additional Response Fields |
|---|---|
| `POST /v1/sandbox/tenants` | `tenant_id` (`string`), `api_key` (`string`), `ndr_events` (`integer`: `2000`) |
| `GET /v1/ndr` | Wrapper: `data` (`array`), `page` (`integer`), `per_page` (`integer`), `total` (`integer`), `next_page` (`integer \| null`). When queried with `?awb=`, each item also includes `status` (`"open"`). |
| `GET /v1/shipments/{awb}` | `awb`, `brand`, `status` (`"NDR" \| "REATTEMPT_SCHEDULED" \| "RTO_CONFIRMED"`), `payment_mode` (`"COD" \| "PREPAID_PENDING"`), `cod_amount`, `address` (`{ line1, landmark?, city, pincode }`), `next_attempt` (`null \| { date, slot }`), `opted_out` (`boolean`), `payment_link` (optional `string`, present after `/payment-mode`), `timeline` (`[{ at, event, detail }]`). |
| `GET /v1/pincodes/{pincode}` | `pincode` (`string`), `valid` (`boolean`), `serviceable` (`boolean`). Always HTTP `200`. |
| Write endpoints (`reattempt`, `address`, `payment-mode`, `rto`, `opt-out`) | Return shipment snapshot `{ awb, status, next_attempt, address, payment_mode, payment_link, opted_out }`. |
| Error responses | `{ error: { code, message } }`. Observed codes: `UNAUTHORIZED` (401), `NOT_FOUND` (404), `OPTED_OUT` (409), `BAD_DATE` (422), `BAD_PINCODE` (422), `NOT_SERVICEABLE` (422). |
