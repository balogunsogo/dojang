-- DOJANG Phase 17B: friend-challenge rivalry history.
-- Additive: a new table only. No existing table, row or policy is changed.
-- Apply with `supabase db push` (or paste into the SQL editor).
--
-- One row per account: the rivalry history JSON the game validates on every
-- read (at most 100 series records). Friends appear only as an opaque random
-- id and the nickname they chose; no account id, e-mail or room credential is
-- stored. Rows are private to their owner (RLS below); there is no way to read
-- another player's history.

create table if not exists public.player_rivalries (
  user_id uuid primary key references auth.users on delete cascade,
  rivals jsonb not null check (jsonb_typeof(rivals) = 'object' and pg_column_size(rivals) <= 131072),
  version int not null default 1,
  schema_version int not null default 1,
  updated_at timestamptz not null default now()
);

-- Optimistic concurrency, as open_state: every update must advance the version by one.
create or replace function public.player_rivalries_version() returns trigger
language plpgsql as $$
begin
  if new.version <> old.version + 1 then
    raise exception 'player_rivalries version conflict' using errcode = '40001';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists player_rivalries_version on public.player_rivalries;
create trigger player_rivalries_version before update on public.player_rivalries
  for each row execute function public.player_rivalries_version();

alter table public.player_rivalries enable row level security;
drop policy if exists "select own rivalries" on public.player_rivalries;
create policy "select own rivalries" on public.player_rivalries for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "insert own rivalries" on public.player_rivalries;
create policy "insert own rivalries" on public.player_rivalries for insert to authenticated
  with check (user_id = auth.uid());
drop policy if exists "update own rivalries" on public.player_rivalries;
create policy "update own rivalries" on public.player_rivalries for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No delete policy: the row goes with the account (on delete cascade).

revoke all on public.player_rivalries from anon;
