-- Bonus 4: Extend existing brand_configs table & add immutable audit log
-- Preserves existing schema and safety CHECK constraints (no parallel config table).

alter table public.brand_configs
  add column if not exists display_name text,
  add column if not exists disabled_actions jsonb not null default '[]'::jsonb,
  add column if not exists greeting_template text,
  add column if not exists closing_template text,
  add column if not exists reminder_template text,
  add column if not exists voice_fallback_enabled boolean not null default false,
  add column if not exists is_active boolean not null default true,
  add column if not exists updated_by uuid references public.ops_users(id) on delete set null;

create table if not exists public.brand_config_audit_logs (
  id uuid primary key default gen_random_uuid(),
  brand_config_id uuid not null references public.brand_configs(id) on delete cascade,
  brand_name text not null,
  changed_by_ops_user_id uuid references public.ops_users(id) on delete set null,
  changed_by_email text not null,
  previous_config jsonb not null,
  new_config jsonb not null,
  changed_at timestamptz not null default now()
);

create index if not exists idx_brand_config_audit_brand_id
  on public.brand_config_audit_logs(brand_config_id, changed_at desc);

alter table public.brand_config_audit_logs enable row level security;

create policy brand_config_audit_select_ops on public.brand_config_audit_logs
  for select to authenticated using (public.is_active_ops_user());
