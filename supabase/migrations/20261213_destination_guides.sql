-- Step 5b: Destination guide cache table (service role access only)
create table if not exists public.destination_guides (
  id uuid primary key default gen_random_uuid(),
  cache_key text not null unique,
  kind text not null check (kind in ('destination', 'visa')),
  destination_normalized text not null,
  season_or_passport text not null,
  payload jsonb not null,
  grounded boolean not null default false,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_destination_guides_expires_at
  on public.destination_guides (expires_at);

alter table public.destination_guides enable row level security;

drop policy if exists destination_guides_deny_clients on public.destination_guides;
create policy destination_guides_deny_clients
  on public.destination_guides
  for all
  to anon, authenticated
  using (false)
  with check (false);
