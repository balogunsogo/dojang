-- DOJANG Phase 17A: fighter cosmetics (looks and presets).
-- Additive: a new table only. No existing table, row or policy is changed.
-- Apply with `supabase db push` (or paste into the SQL editor).
--
-- One row per account: the wardrobe JSON the game validates on every read
-- (cosmetics never affect play, so the server only bounds its size and shape).
-- Unlocks are not stored here: they are derived from progress_events.

create table if not exists public.player_cosmetics (
  user_id uuid primary key references auth.users on delete cascade,
  wardrobe jsonb not null check (jsonb_typeof(wardrobe) = 'object' and pg_column_size(wardrobe) <= 16384),
  version int not null default 1,
  schema_version int not null default 1,
  updated_at timestamptz not null default now()
);

-- Optimistic concurrency, as open_state: every update must advance the version by one.
create or replace function public.player_cosmetics_version() returns trigger
language plpgsql as $$
begin
  if new.version <> old.version + 1 then
    raise exception 'player_cosmetics version conflict' using errcode = '40001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists player_cosmetics_version on public.player_cosmetics;
create trigger player_cosmetics_version before update on public.player_cosmetics
  for each row execute function public.player_cosmetics_version();

alter table public.player_cosmetics enable row level security;
drop policy if exists "select own cosmetics" on public.player_cosmetics;
create policy "select own cosmetics" on public.player_cosmetics for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "insert own cosmetics" on public.player_cosmetics;
create policy "insert own cosmetics" on public.player_cosmetics for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "update own cosmetics" on public.player_cosmetics;
create policy "update own cosmetics" on public.player_cosmetics for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No delete policy: the row goes with the account (on delete cascade).

revoke all on public.player_cosmetics from anon;
