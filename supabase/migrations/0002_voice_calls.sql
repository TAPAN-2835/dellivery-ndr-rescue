-- Bonus 3: Outbound Voice Call Fallback Schema
-- Preserves existing 10 core tables and enforces idempotent call-job creation.

create table if not exists public.voice_call_jobs (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  awb text not null,
  idempotency_key text not null unique,
  provider text not null default 'twilio',
  provider_call_sid text unique,
  phone_masked text not null,
  language text not null default 'en'
    check (language in ('en', 'hi', 'hinglish', 'ta')),
  status text not null default 'queued'
    check (status in (
      'queued',
      'initiated',
      'ringing',
      'answered',
      'completed',
      'no_answer',
      'busy',
      'failed',
      'cancelled'
    )),
  attempts smallint not null default 0 check (attempts >= 0),
  max_attempts smallint not null default 2 check (max_attempts between 1 and 3),
  dtmf_digit text,
  speech_result text,
  customer_intent text
    check (customer_intent is null or customer_intent in (
      'reattempt_interest',
      'prepaid_interest',
      'rto_request',
      'opt_out',
      'invalid_or_ambiguous'
    )),
  processed_event_keys jsonb not null default '[]'::jsonb,
  error_message text,
  scheduled_for timestamptz not null default now(),
  initiated_at timestamptz,
  answered_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_voice_call_jobs_shipment_id on public.voice_call_jobs(shipment_id);
create index if not exists idx_voice_call_jobs_conversation_id on public.voice_call_jobs(conversation_id);
create index if not exists idx_voice_call_jobs_status on public.voice_call_jobs(status);
create index if not exists idx_voice_call_jobs_awb on public.voice_call_jobs(awb);

create trigger trg_voice_call_jobs_updated_at
  before update on public.voice_call_jobs
  for each row execute function public.set_updated_at();

alter table public.voice_call_jobs enable row level security;

create policy voice_call_jobs_select_ops on public.voice_call_jobs
  for select to authenticated using (public.is_active_ops_user());
