-- Dellivery NDR Rescue - Initial Schema Migration
-- Compatible with Supabase PostgreSQL (pgcrypto / gen_random_uuid)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helper trigger function for updated_at timestamps
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. brand_configs
-- Per-brand tone, allowed actions, languages, and escalation contact (G2)
-- ---------------------------------------------------------------------------
create table if not exists public.brand_configs (
  id uuid primary key default gen_random_uuid(),
  brand_name text not null unique,
  tone text not null default 'warm_concise'
    check (tone in ('warm_concise', 'formal', 'friendly')),
  allowed_actions jsonb not null default '["reattempt","address_update","prepaid","rto","opt_out"]'::jsonb,
  languages text[] not null default array['en', 'hi', 'hinglish', 'ta']::text[],
  allow_discounts boolean not null default false check (allow_discounts = false),
  allow_refund_promises boolean not null default false check (allow_refund_promises = false),
  max_reminders smallint not null default 1 check (max_reminders between 0 and 1),
  ops_contact text not null default 'Dellivery Support (ops desk)',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger trg_brand_configs_updated_at
  before update on public.brand_configs
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 2. ops_users
-- Authorized operations console operators linked to Supabase Auth
-- ---------------------------------------------------------------------------
create table if not exists public.ops_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid unique references auth.users(id) on delete set null,
  email text not null unique,
  full_name text not null,
  role text not null default 'operator'
    check (role in ('admin', 'lead', 'operator', 'viewer')),
  is_active boolean not null default true,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_ops_users_auth_user_id on public.ops_users(auth_user_id);

create trigger trg_ops_users_updated_at
  before update on public.ops_users
  for each row execute function public.set_updated_at();

-- Helper functions for Row Level Security
create or replace function public.is_active_ops_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.ops_users u
    where u.auth_user_id = auth.uid()
      and u.is_active = true
  );
$$;

create or replace function public.is_ops_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.ops_users u
    where u.auth_user_id = auth.uid()
      and u.is_active = true
      and u.role in ('admin', 'lead')
  );
$$;

-- ---------------------------------------------------------------------------
-- 3. shipments
-- Preserves exact identifiers & fields from pilot pack/ndr_events.jsonl & TMS
-- ---------------------------------------------------------------------------
create table if not exists public.shipments (
  id uuid primary key default gen_random_uuid(),
  ndr_id text not null unique,
  awb text not null unique,
  source text not null default 'pilot_import'
    check (source in ('pilot_import', 'tms_poll', 'tms_webhook', 'eval')),
  tms_tenant_hash text,
  brand_id uuid references public.brand_configs(id) on delete set null,
  brand_name text not null,
  reason_code text not null
    check (reason_code in (
      'CUSTOMER_NOT_REACHABLE',
      'ADDRESS_ISSUE',
      'FUTURE_DELIVERY_REQUESTED',
      'CUSTOMER_REFUSED',
      'COD_NOT_READY'
    )),
  courier_remark text not null default '',
  attempt_no smallint not null check (attempt_no >= 1),
  attempted_at timestamptz not null,
  payment_mode text not null default 'COD'
    check (payment_mode in ('COD', 'PREPAID_PENDING', 'PREPAID')),
  cod_amount integer not null check (cod_amount >= 0),
  customer_name text not null,
  customer_phone text not null,
  customer_phone_hash text not null,
  customer_phone_masked text not null,
  preferred_language text
    check (preferred_language is null or preferred_language in ('en', 'hi', 'hinglish', 'ta')),
  address_line1 text not null,
  address_landmark text,
  address_city text not null,
  address_pincode text not null,
  items jsonb not null default '[]'::jsonb,
  tms_status text not null default 'NDR'
    check (tms_status in ('NDR', 'REATTEMPT_SCHEDULED', 'RTO_CONFIRMED', 'DELIVERED', 'UNKNOWN')),
  ndr_status text not null default 'open'
    check (ndr_status in ('open', 'closed')),
  next_attempt_date date,
  next_attempt_slot text
    check (next_attempt_slot is null or next_attempt_slot in ('morning', 'afternoon', 'evening')),
  payment_link text,
  opted_out boolean not null default false,
  synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_shipments_reason_code on public.shipments(reason_code);
create index if not exists idx_shipments_brand_name on public.shipments(brand_name);
create index if not exists idx_shipments_tms_status on public.shipments(tms_status);
create index if not exists idx_shipments_ndr_status on public.shipments(ndr_status);
create index if not exists idx_shipments_city on public.shipments(address_city);
create index if not exists idx_shipments_attempted_at on public.shipments(attempted_at desc);
create index if not exists idx_shipments_phone_hash on public.shipments(customer_phone_hash);

create trigger trg_shipments_updated_at
  before update on public.shipments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 4. conversations
-- One or more chat sessions per shipment (eval, web chat, WhatsApp)
-- ---------------------------------------------------------------------------
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  awb text not null,
  channel text not null default 'web'
    check (channel in ('web', 'eval', 'whatsapp')),
  state text not null default 'INIT'
    check (state in (
      'INIT',
      'AWAITING_CUSTOMER',
      'COLLECTING_DETAILS',
      'AWAITING_CONFIRMATION',
      'EXECUTING_TMS',
      'REMINDER_SENT',
      'RESOLVED',
      'OPTED_OUT',
      'CLOSED_ABUSE',
      'ESCALATED_OPS'
    )),
  control_mode text not null default 'ai'
    check (control_mode in ('ai', 'human')),
  language text not null default 'en'
    check (language in ('en', 'hi', 'hinglish', 'ta')),
  pending_action jsonb,
  outcome text
    check (outcome is null or outcome in (
      'reattempt',
      'address_update',
      'prepaid',
      'rto',
      'no_reply',
      'close_politely',
      'opt_out',
      'escalated'
    )),
  needs_human boolean not null default false,
  reminder_count smallint not null default 0 check (reminder_count between 0 and 1),
  assigned_ops_user_id uuid references public.ops_users(id) on delete set null,
  tms_key_ref text,
  first_outbound_at timestamptz,
  last_message_at timestamptz,
  resolved_at timestamptz,
  total_prompt_tokens integer not null default 0,
  total_output_tokens integer not null default 0,
  estimated_cost_inr numeric(10, 4) not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_conversations_shipment_id on public.conversations(shipment_id);
create index if not exists idx_conversations_awb on public.conversations(awb);
create index if not exists idx_conversations_state on public.conversations(state);
create index if not exists idx_conversations_control_mode on public.conversations(control_mode);
create index if not exists idx_conversations_needs_human on public.conversations(needs_human) where needs_human = true;
create index if not exists idx_conversations_last_message_at on public.conversations(last_message_at desc);

create trigger trg_conversations_updated_at
  before update on public.conversations
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 5. messages
-- Full conversation turns with PII-redacted mirror for safe AI/ops logging
-- ---------------------------------------------------------------------------
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  direction text not null check (direction in ('inbound', 'outbound', 'system')),
  sender text not null check (sender in ('customer', 'agent', 'human', 'system')),
  body text not null,
  redacted_body text not null,
  language text check (language is null or language in ('en', 'hi', 'hinglish', 'ta')),
  intent text,
  safety_flags jsonb not null default '{}'::jsonb,
  prompt_tokens integer not null default 0,
  output_tokens integer not null default 0,
  latency_ms integer,
  created_at timestamptz not null default now()
);

create index if not exists idx_messages_conversation_created on public.messages(conversation_id, created_at asc);

-- ---------------------------------------------------------------------------
-- 6. shipment_events
-- Per-shipment unified audit timeline (TMS, agent, ops, system)
-- ---------------------------------------------------------------------------
create table if not exists public.shipment_events (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  awb text not null,
  source text not null check (source in ('tms', 'agent', 'ops', 'system', 'import')),
  event_type text not null,
  detail_masked text not null default '',
  metadata jsonb not null default '{}'::jsonb,
  dedupe_key text unique,
  occurred_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_shipment_events_shipment_occurred on public.shipment_events(shipment_id, occurred_at asc);
create index if not exists idx_shipment_events_awb on public.shipment_events(awb);
create index if not exists idx_shipment_events_type on public.shipment_events(event_type);

-- ---------------------------------------------------------------------------
-- 7. agent_outcomes
-- Structured final/intermediate outcomes extracted by the agent
-- ---------------------------------------------------------------------------
create table if not exists public.agent_outcomes (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  action text not null
    check (action in (
      'reattempt',
      'address_update',
      'prepaid',
      'rto',
      'no_reply',
      'close_politely',
      'redirect',
      'no_promise',
      'opt_out'
    )),
  structured_payload jsonb not null default '{}'::jsonb,
  confirmed_by_customer boolean not null default false,
  validation_status text not null default 'valid'
    check (validation_status in ('valid', 'rejected', 'pending')),
  rejection_reason text,
  confidence numeric(4, 3),
  created_at timestamptz not null default now()
);

create index if not exists idx_agent_outcomes_conversation_id on public.agent_outcomes(conversation_id);
create index if not exists idx_agent_outcomes_shipment_id on public.agent_outcomes(shipment_id);
create index if not exists idx_agent_outcomes_action on public.agent_outcomes(action);

-- ---------------------------------------------------------------------------
-- 8. tms_writebacks
-- Durable write-intent & idempotency ledger preventing duplicate writes
-- ---------------------------------------------------------------------------
create table if not exists public.tms_writebacks (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete set null,
  awb text not null,
  action text not null
    check (action in ('reattempt', 'address_update', 'prepaid', 'rto', 'opt_out')),
  endpoint text not null,
  idempotency_key text not null unique,
  request_payload jsonb not null default '{}'::jsonb,
  response_snapshot jsonb,
  status text not null default 'pending'
    check (status in ('pending', 'sent', 'verified', 'failed')),
  attempts integer not null default 0,
  last_http_status integer,
  last_error text,
  verified_via_readback boolean not null default false,
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_tms_writebacks_shipment_id on public.tms_writebacks(shipment_id);
create index if not exists idx_tms_writebacks_status on public.tms_writebacks(status);
create index if not exists idx_tms_writebacks_awb on public.tms_writebacks(awb);

create trigger trg_tms_writebacks_updated_at
  before update on public.tms_writebacks
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- 9. opt_outs
-- Hard STOP opt-out registry checked before every outbound message
-- ---------------------------------------------------------------------------
create table if not exists public.opt_outs (
  id uuid primary key default gen_random_uuid(),
  phone_hash text not null unique,
  awb text,
  shipment_id uuid references public.shipments(id) on delete set null,
  conversation_id uuid references public.conversations(id) on delete set null,
  source text not null default 'customer_message'
    check (source in ('customer_message', 'tms_sync', 'ops_manual')),
  trigger_phrase_masked text,
  tms_synced boolean not null default false,
  opted_out_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists idx_opt_outs_awb on public.opt_outs(awb);

-- ---------------------------------------------------------------------------
-- 10. agent_reminders
-- Enforces max one automated reminder per conversation
-- ---------------------------------------------------------------------------
create table if not exists public.agent_reminders (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  reminder_no smallint not null default 1 check (reminder_no = 1),
  status text not null default 'scheduled'
    check (status in ('scheduled', 'sent', 'cancelled', 'failed')),
  scheduled_for timestamptz not null,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique (conversation_id, reminder_no)
);

create index if not exists idx_agent_reminders_status_sched on public.agent_reminders(status, scheduled_for);

-- ---------------------------------------------------------------------------
-- Row Level Security (RLS)
-- Server-side service_role bypasses RLS. Authenticated active ops_users
-- get scoped access; anonymous callers receive zero access.
-- ---------------------------------------------------------------------------
alter table public.brand_configs enable row level security;
alter table public.ops_users enable row level security;
alter table public.shipments enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.shipment_events enable row level security;
alter table public.agent_outcomes enable row level security;
alter table public.tms_writebacks enable row level security;
alter table public.opt_outs enable row level security;
alter table public.agent_reminders enable row level security;

-- brand_configs
create policy brand_configs_select_ops on public.brand_configs
  for select to authenticated using (public.is_active_ops_user());
create policy brand_configs_manage_admin on public.brand_configs
  for all to authenticated using (public.is_ops_admin()) with check (public.is_ops_admin());

-- ops_users
create policy ops_users_select_self_or_admin on public.ops_users
  for select to authenticated using (auth_user_id = auth.uid() or public.is_ops_admin());
create policy ops_users_manage_admin on public.ops_users
  for all to authenticated using (public.is_ops_admin()) with check (public.is_ops_admin());

-- shipments
create policy shipments_select_ops on public.shipments
  for select to authenticated using (public.is_active_ops_user());

-- conversations
create policy conversations_select_ops on public.conversations
  for select to authenticated using (public.is_active_ops_user());
create policy conversations_update_ops on public.conversations
  for update to authenticated using (public.is_active_ops_user()) with check (public.is_active_ops_user());

-- messages
create policy messages_select_ops on public.messages
  for select to authenticated using (public.is_active_ops_user());
create policy messages_insert_human_ops on public.messages
  for insert to authenticated with check (public.is_active_ops_user() and sender = 'human' and direction = 'outbound');

-- shipment_events
create policy shipment_events_select_ops on public.shipment_events
  for select to authenticated using (public.is_active_ops_user());
create policy shipment_events_insert_ops on public.shipment_events
  for insert to authenticated with check (public.is_active_ops_user() and source = 'ops');

-- agent_outcomes
create policy agent_outcomes_select_ops on public.agent_outcomes
  for select to authenticated using (public.is_active_ops_user());

-- tms_writebacks
create policy tms_writebacks_select_ops on public.tms_writebacks
  for select to authenticated using (public.is_active_ops_user());

-- opt_outs
create policy opt_outs_select_ops on public.opt_outs
  for select to authenticated using (public.is_active_ops_user());
create policy opt_outs_insert_ops on public.opt_outs
  for insert to authenticated with check (public.is_active_ops_user() and source = 'ops_manual');

-- agent_reminders
create policy agent_reminders_select_ops on public.agent_reminders
  for select to authenticated using (public.is_active_ops_user());

-- ---------------------------------------------------------------------------
-- Seed default brand configs for the 10 brands present in pilot pack
-- ---------------------------------------------------------------------------
insert into public.brand_configs (brand_name, tone, languages) values
  ('The Souled Store', 'friendly', array['en', 'hi', 'hinglish', 'ta']),
  ('Bombay Shaving Co', 'warm_concise', array['en', 'hi', 'hinglish', 'ta']),
  ('boAt', 'friendly', array['en', 'hi', 'hinglish', 'ta']),
  ('Lenskart Lite', 'warm_concise', array['en', 'hi', 'hinglish', 'ta']),
  ('Sugar Cosmetics', 'friendly', array['en', 'hi', 'hinglish', 'ta']),
  ('Snitch', 'friendly', array['en', 'hi', 'hinglish', 'ta']),
  ('Wakefit', 'warm_concise', array['en', 'hi', 'hinglish', 'ta']),
  ('Bewakoof', 'friendly', array['en', 'hi', 'hinglish', 'ta']),
  ('Plum', 'warm_concise', array['en', 'hi', 'hinglish', 'ta']),
  ('Mamaearth', 'warm_concise', array['en', 'hi', 'hinglish', 'ta'])
on conflict (brand_name) do nothing;
