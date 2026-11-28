-- XENO GUARD database. Run once in the Supabase SQL Editor.
-- Players cannot read or write any table directly. Everything goes through the functions below.
-- There is deliberately no "banned" column and no function that restricts an account.

create table public.guard_admins (user_id uuid primary key references auth.users(id) on delete cascade);

create table public.guard_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  bot_rating   integer not null check (bot_rating between 100 and 3400),
  player_color text not null check (player_color in ('w','b')),
  time_control text not null check (char_length(time_control) between 1 and 30),
  started_at   timestamptz not null default now()
);
create index on public.guard_sessions (user_id, started_at);

create table public.guard_games (
  id             uuid primary key references public.guard_sessions(id) on delete cascade,
  user_id        uuid not null references auth.users(id) on delete cascade,
  bot_rating     integer not null,
  player_color   text not null,
  time_control   text not null,
  moves          text[] not null,
  think_ms       integer[] not null,          -- one entry per half-move; null for the bot's moves
  outcome        text not null check (outcome in ('win','loss','draw')),
  assisted       boolean not null,            -- in-game hint or undo was used
  client_version text not null check (char_length(client_version) <= 20),
  started_at     timestamptz not null,
  received_at    timestamptz not null default now(),
  timing_ok      boolean not null,            -- reported think time fits inside server-measured time
  status         text not null default 'pending' check (status in ('pending','analyzed','invalid'))
);
create index on public.guard_games (user_id, started_at);
create index on public.guard_games (status);

create table public.guard_analyses (
  game_id      uuid primary key references public.guard_games(id) on delete cascade,
  features     jsonb not null,
  evidence     jsonb not null check (octet_length(evidence::text) < 400000),
  engine       text not null,
  core_version text not null,
  analyzed_by  uuid not null,
  analyzed_at  timestamptz not null default now()
);

create table public.guard_flags (
  id         uuid primary key default gen_random_uuid(),
  game_id    uuid not null unique references public.guard_games(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  details    jsonb not null,
  current    boolean not null default true,   -- false if later games no longer support it
  status     text not null default 'open' check (status in ('open','no_concern','inconclusive','concern_noted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- append-only history of human decisions
create table public.guard_reviews (
  id         bigint generated always as identity primary key,
  flag_id    uuid not null references public.guard_flags(id) on delete cascade,
  reviewer   uuid not null,
  decision   text not null check (decision in ('open','no_concern','inconclusive','concern_noted')),
  note       text not null check (char_length(btrim(note)) between 5 and 2000),
  created_at timestamptz not null default now()
);

create function public.guard_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((auth.jwt()->>'is_anonymous')::boolean, false) = false
     and exists (select 1 from public.guard_admins a where a.user_id = auth.uid())
$$;

-- ---------- player functions ----------
create function public.guard_start(p_bot integer, p_color text, p_time text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); new_id uuid;
begin
  if me is null then raise exception 'sign-in required'; end if;
  if (select count(*) from public.guard_sessions s where s.user_id = me and s.started_at > now() - interval '1 hour') >= 60
    then raise exception 'too many games in one hour'; end if;
  insert into public.guard_sessions (user_id, bot_rating, player_color, time_control)
    values (me, p_bot, p_color, p_time) returning id into new_id;
  return new_id;
end $$;

create function public.guard_finish(p_session uuid, p_moves text[], p_think integer[], p_outcome text, p_assisted boolean, p_version text) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); s public.guard_sessions; total bigint; elapsed numeric;
begin
  if me is null then raise exception 'sign-in required'; end if;
  select * into s from public.guard_sessions x where x.id = p_session and x.user_id = me for update;
  if not found then raise exception 'unknown session'; end if;
  -- first upload wins: a stored record can never be replaced
  if exists (select 1 from public.guard_games g where g.id = p_session) then return 'already stored'; end if;
  if p_moves is null or p_think is null or array_ndims(p_moves) <> 1 or array_ndims(p_think) <> 1
     or cardinality(p_moves) not between 1 and 600 or cardinality(p_think) <> cardinality(p_moves)
    then raise exception 'bad game length'; end if;
  if exists (select 1 from unnest(p_moves) m where m is null or m !~ '^[a-h][1-8][a-h][1-8][qrbn]?$')
    then raise exception 'bad move text'; end if;
  if exists (select 1 from unnest(p_think) t where t < 0 or t > 86400000)
    then raise exception 'bad think time'; end if;
  select coalesce(sum(t), 0) into total from unnest(p_think) t;
  elapsed := extract(epoch from (now() - s.started_at));
  insert into public.guard_games (id, user_id, bot_rating, player_color, time_control, moves, think_ms, outcome, assisted, client_version, started_at, timing_ok)
    values (s.id, me, s.bot_rating, s.player_color, s.time_control, p_moves, p_think, p_outcome, p_assisted, p_version, s.started_at, total / 1000.0 <= elapsed + 5);
  return 'stored';
end $$;

create function public.guard_export_my_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(g) - 'user_id' order by g.started_at), '[]'::jsonb)
  from public.guard_games g where g.user_id = auth.uid()
$$;

-- removes sessions, games, analyses, flags and review notes for the caller
create function public.guard_delete_my_data() returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); n integer;
begin
  if me is null then raise exception 'sign-in required'; end if;
  select count(*) into n from public.guard_games g where g.user_id = me;
  delete from public.guard_sessions x where x.user_id = me;
  return n;
end $$;

-- ---------- reviewer functions ----------
create function public.guard_save_analysis(p_game uuid, p_valid boolean, p_features jsonb, p_evidence jsonb, p_engine text, p_core text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.guard_is_admin() then raise exception 'admins only'; end if;
  update public.guard_games g set status = case when p_valid then 'analyzed' else 'invalid' end where g.id = p_game;
  if not found then raise exception 'unknown game'; end if;
  insert into public.guard_analyses (game_id, features, evidence, engine, core_version, analyzed_by)
    values (p_game, p_features, p_evidence, p_engine, p_core, auth.uid())
  on conflict (game_id) do update set features = excluded.features, evidence = excluded.evidence, engine = excluded.engine,
    core_version = excluded.core_version, analyzed_by = excluded.analyzed_by, analyzed_at = now();
end $$;

-- replaces the set of supported flags for one player. Human decisions are never changed here.
create function public.guard_sync_flags(p_user uuid, p_considered uuid[], p_flags jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare f jsonb;
begin
  if not public.guard_is_admin() then raise exception 'admins only'; end if;
  -- only games that were looked at again can lose support; older flags are left as they are
  update public.guard_flags x set current = false, updated_at = now() where x.user_id = p_user and x.current and x.game_id = any(p_considered);
  for f in select * from jsonb_array_elements(p_flags) loop
    if not exists (select 1 from public.guard_games g where g.id = (f->>'gameId')::uuid and g.user_id = p_user)
      then raise exception 'game does not belong to player'; end if;
    insert into public.guard_flags (game_id, user_id, details) values ((f->>'gameId')::uuid, p_user, f)
    on conflict (game_id) do update set details = excluded.details, current = true, updated_at = now();
  end loop;
end $$;

create function public.guard_review(p_flag uuid, p_decision text, p_note text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.guard_is_admin() then raise exception 'admins only'; end if;
  insert into public.guard_reviews (flag_id, reviewer, decision, note) values (p_flag, auth.uid(), p_decision, p_note);
  update public.guard_flags x set status = p_decision, updated_at = now() where x.id = p_flag;
end $$;

-- retention: removes games older than the given number of days (never less than 30)
create function public.guard_purge(p_days integer) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.guard_is_admin() then raise exception 'admins only'; end if;
  if p_days is null or p_days < 30 then raise exception 'keep at least 30 days'; end if;
  delete from public.guard_sessions x where x.started_at < now() - make_interval(days => p_days);
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- access rules ----------
revoke all on table public.guard_admins, public.guard_sessions, public.guard_games, public.guard_analyses, public.guard_flags, public.guard_reviews from public, anon, authenticated;
grant select on table public.guard_games, public.guard_analyses, public.guard_flags, public.guard_reviews to authenticated;  -- rows still limited to admins below

alter table public.guard_admins   enable row level security;
alter table public.guard_sessions enable row level security;
alter table public.guard_games    enable row level security;
alter table public.guard_analyses enable row level security;
alter table public.guard_flags    enable row level security;
alter table public.guard_reviews  enable row level security;

create policy "admins read games"    on public.guard_games    for select to authenticated using ((select public.guard_is_admin()));
create policy "admins read analyses" on public.guard_analyses for select to authenticated using ((select public.guard_is_admin()));
create policy "admins read flags"    on public.guard_flags    for select to authenticated using ((select public.guard_is_admin()));
create policy "admins read reviews"  on public.guard_reviews  for select to authenticated using ((select public.guard_is_admin()));

do $$ declare f text; begin
  foreach f in array array['guard_is_admin()','guard_start(integer,text,text)','guard_finish(uuid,text[],integer[],text,boolean,text)',
    'guard_export_my_data()','guard_delete_my_data()','guard_save_analysis(uuid,boolean,jsonb,jsonb,text,text)',
    'guard_sync_flags(uuid,uuid[],jsonb)','guard_review(uuid,text,text)','guard_purge(integer)'] loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
