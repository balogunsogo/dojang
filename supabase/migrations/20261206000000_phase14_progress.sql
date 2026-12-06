-- DOJANG Phase 14: cloud progress (handoff §6.2).
-- Apply to your Supabase project with `supabase db push` (or paste into the SQL editor).
-- Every table has row-level security; each user can reach only their own rows.

-- ── Progression events: append-only, deduplicated by the device-generated id ──
create table if not exists public.progress_events (
  id uuid primary key,             -- generated on the device; the dedupe key
  user_id uuid not null references auth.users on delete cascade,
  device_id uuid not null,
  kind text not null check (kind in ('match.finished', 'training.finished', 'open.entered', 'open.bout', 'open.finished', 'belt.promoted', 'achievement.earned', 'progress.reset')),
  payload jsonb not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  schema_version int not null default 1
);
create index if not exists progress_events_user_received on public.progress_events (user_id, received_at);

-- The pull cursor is received_at: the server sets it, never the client.
create or replace function public.progress_events_received_at() returns trigger
language plpgsql as $$
begin
  new.received_at := now();
  return new;
end $$;
drop trigger if exists progress_events_received_at on public.progress_events;
create trigger progress_events_received_at before insert on public.progress_events
  for each row execute function public.progress_events_received_at();

alter table public.progress_events enable row level security;
drop policy if exists "insert own events" on public.progress_events;
create policy "insert own events" on public.progress_events for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "select own events" on public.progress_events;
create policy "select own events" on public.progress_events for select to authenticated
  using (user_id = auth.uid());
-- No update or delete policies: events are append-only (rows go with the user on account deletion).

-- ── Legacy baselines: one v1 save per (user, install), imported once ─────────
create table if not exists public.legacy_baselines (
  user_id uuid not null references auth.users on delete cascade,
  install_id uuid not null,
  content_hash text not null,
  payload jsonb not null,          -- migrated Progress + TournamentSave counters at migration time
  policy text not null default 'adopt' check (policy in ('adopt', 'max', 'add')),
  imported_at timestamptz not null default now(),
  primary key (user_id, install_id)
);
alter table public.legacy_baselines enable row level security;
drop policy if exists "insert own baselines" on public.legacy_baselines;
create policy "insert own baselines" on public.legacy_baselines for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "select own baselines" on public.legacy_baselines;
create policy "select own baselines" on public.legacy_baselines for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "update own baseline policy" on public.legacy_baselines;
create policy "update own baseline policy" on public.legacy_baselines for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- Only the policy column may change.
revoke update on public.legacy_baselines from authenticated;
grant update (policy) on public.legacy_baselines to authenticated;

-- ── The single active Dojang Open per account (optimistic concurrency) ───────
create table if not exists public.open_state (
  user_id uuid primary key references auth.users on delete cascade,
  active jsonb,                    -- ActiveOpen or null
  version int not null default 0,
  updated_at timestamptz not null default now()
);
create or replace function public.open_state_version() returns trigger
language plpgsql as $$
begin
  if new.version <> old.version + 1 then
    raise exception 'open_state version conflict' using errcode = '40001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists open_state_version on public.open_state;
create trigger open_state_version before update on public.open_state
  for each row execute function public.open_state_version();

alter table public.open_state enable row level security;
drop policy if exists "select own open" on public.open_state;
create policy "select own open" on public.open_state for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "insert own open" on public.open_state;
create policy "insert own open" on public.open_state for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "update own open" on public.open_state;
create policy "update own open" on public.open_state for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Signed-out visitors get nothing.
revoke all on public.progress_events, public.legacy_baselines, public.open_state from anon;
