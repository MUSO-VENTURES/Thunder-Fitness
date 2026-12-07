-- Thunder Charge: live beta schema
-- Run once in the Supabase SQL editor (or `supabase db push`).
-- Everything members can't be trusted to write themselves (points, check-ins,
-- belts, roles) is only changed through the security-definer functions below,
-- and every table has row level security on.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables

-- The gym's calendar day, so a 9pm check-in in California isn't "tomorrow" in UTC.
create or replace function public.gym_today() returns date
language sql stable as $$ select (now() at time zone 'America/Los_Angeles')::date $$;

create table public.locations (
  id         text primary key,
  name       text not null,
  sort_order int  not null default 0
);

insert into public.locations (id, name, sort_order) values
  ('livermore', 'Livermore', 1),
  ('newark',    'Newark',    2),
  ('sanjose',   'San Jose',  3);

create table public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  display_name      text check (char_length(display_name) between 2 and 40),
  location_id       text references public.locations (id),
  program           text not null default 'strength'
                    check (program in ('strength', 'dojo', 'both')),
  belt              text check (belt in ('white', 'blue', 'purple', 'brown', 'black')),
  stripes           int  not null default 0 check (stripes between 0 and 4),
  avatar_url        text,
  role              text not null default 'member'
                    check (role in ('member', 'trainer', 'admin', 'kiosk')),
  show_on_board     boolean not null default false,
  -- Leaderboard access: a trainer approves each member before they can see the
  -- leaderboard or appear on it (in the app or on the TV board).
  approved          boolean not null default false,
  -- What the person signed up as. 'trainer' sign-ups stay members until an
  -- admin confirms them (role is never self-assigned).
  requested_role    text not null default 'member' check (requested_role in ('member', 'trainer')),
  approved_by       uuid references auth.users (id),
  approved_at       timestamptz,
  is_adult          boolean not null default false,
  accepted_terms_at timestamptz,
  created_at        timestamptz not null default now()
);

create table public.point_rules (
  kind    text primary key,
  label   text not null,
  points  int  not null check (points between 0 and 1000),
  enabled boolean not null default true
);

insert into public.point_rules (kind, label, points, enabled) values
  ('checkin',        'Check-in',                    10, true),
  ('streak_bonus',   '7-day streak bonus',          20, true),
  ('pr',             'New PR logged',               75, true),
  ('workout',        'Workout completed',           30, true),
  ('referral',       'Referral / day-pass guest',   25, true),
  ('family_addon',   'Family add-on signup',        50, false);

create table public.checkins (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  location_id text not null references public.locations (id),
  day         date not null,
  created_at  timestamptz not null default now(),
  unique (member_id, day)
);

create table public.checkin_codes (
  location_id text not null references public.locations (id),
  day         date not null,
  code        text not null,
  primary key (location_id, day)
);

create table public.challenges (
  id          bigint generated always as identity primary key,
  title       text not null check (char_length(title) between 3 and 80),
  description text,
  location_id text references public.locations (id),          -- null = gym-wide
  audience    text not null default 'everyone'
              check (audience in ('everyone', 'new_members', 'dojo')),
  metric      text not null default 'checkins'
              check (metric in ('checkins', 'manual')),
  target      int  not null check (target > 0),
  points      int  not null check (points between 0 and 2000),
  starts_on   date not null default public.gym_today(),
  ends_on     date not null,
  status      text not null default 'published'
              check (status in ('draft', 'published', 'closed')),
  created_by  uuid references public.profiles (id),
  created_at  timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table public.challenge_completions (
  challenge_id bigint not null references public.challenges (id) on delete cascade,
  member_id    uuid   not null references public.profiles (id) on delete cascade,
  completed_at timestamptz not null default now(),
  primary key (challenge_id, member_id)
);

create table public.point_events (
  id           bigint generated always as identity primary key,
  member_id    uuid not null references public.profiles (id) on delete cascade,
  points       int  not null,
  kind         text not null,
  note         text,
  challenge_id bigint references public.challenges (id) on delete set null,
  awarded_by   uuid references public.profiles (id),
  created_at   timestamptz not null default now()
);
create index point_events_member_idx on public.point_events (member_id, created_at desc);
create index point_events_created_idx on public.point_events (created_at desc);

create table public.belt_promotions (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references public.profiles (id) on delete cascade,
  belt        text not null,
  stripes     int  not null,
  promoted_by uuid references public.profiles (id),
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- helpers


create or replace function public.my_role() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role in ('trainer', 'admin') from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.member_streak(p_member uuid) returns int
language sql stable security definer set search_path = public as $$
  with days as (
    select day, day - (row_number() over (order by day))::int as grp
    from public.checkins where member_id = p_member
  ), runs as (
    select max(day) as last_day, count(*)::int as len from days group by grp
  )
  select coalesce((select len from runs
                   where last_day >= public.gym_today() - 1
                   order by last_day desc limit 1), 0)
$$;

-- New sign-ups get an empty member profile; onboarding fills it in.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- row level security

alter table public.locations             enable row level security;
alter table public.profiles              enable row level security;
alter table public.point_rules           enable row level security;
alter table public.checkins              enable row level security;
alter table public.checkin_codes         enable row level security;
alter table public.challenges            enable row level security;
alter table public.challenge_completions enable row level security;
alter table public.point_events          enable row level security;
alter table public.belt_promotions       enable row level security;

create policy "locations are public" on public.locations for select using (true);

create policy "read own profile, staff read all" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_staff());
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
-- Members may only change these columns; role, belt and stripes go through functions.
revoke update on public.profiles from authenticated, anon;
grant update (display_name, location_id, program, avatar_url, show_on_board, is_adult, accepted_terms_at, requested_role)
  on public.profiles to authenticated;

create policy "rules readable" on public.point_rules for select to authenticated using (true);
create policy "staff edit rules" on public.point_rules
  for update to authenticated using (public.is_staff()) with check (public.is_staff());
revoke insert, delete on public.point_rules from authenticated, anon;

create policy "own checkins, staff all" on public.checkins
  for select to authenticated using (member_id = auth.uid() or public.is_staff());

-- checkin_codes: no policies at all, so nobody reads it directly.

create policy "published challenges are public" on public.challenges
  for select using (status = 'published' or public.is_staff());
create policy "staff manage challenges" on public.challenges
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

create policy "own completions, staff all" on public.challenge_completions
  for select to authenticated using (member_id = auth.uid() or public.is_staff());

create policy "own points, staff all" on public.point_events
  for select to authenticated using (member_id = auth.uid() or public.is_staff());

create policy "own promotions, staff all" on public.belt_promotions
  for select to authenticated using (member_id = auth.uid() or public.is_staff());

-- ---------------------------------------------------------------- challenge progress

create or replace function public.challenge_progress(p_challenge public.challenges, p_member uuid)
returns int language sql stable security definer set search_path = public as $$
  select case
    when exists (select 1 from public.challenge_completions
                 where challenge_id = p_challenge.id and member_id = p_member)
      then p_challenge.target
    when p_challenge.metric = 'checkins' then
      (select count(*)::int from public.checkins c
        where c.member_id = p_member
          and c.day between p_challenge.starts_on and p_challenge.ends_on
          and (p_challenge.location_id is null or c.location_id = p_challenge.location_id))
    else 0
  end
$$;

create or replace function public.challenge_applies(p_challenge public.challenges, p_member uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles p
    where p.id = p_member
      and (p_challenge.location_id is null or p.location_id = p_challenge.location_id)
      and case p_challenge.audience
            when 'dojo' then p.program in ('dojo', 'both')
            when 'new_members' then p.created_at >= p_challenge.starts_on - 30
            else true end)
$$;

create or replace function public.complete_challenge_internal(p_challenge bigint, p_member uuid, p_by uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare ch public.challenges;
begin
  select * into ch from public.challenges where id = p_challenge;
  insert into public.challenge_completions (challenge_id, member_id) values (p_challenge, p_member)
    on conflict do nothing;
  if not found then return false; end if;
  insert into public.point_events (member_id, points, kind, note, challenge_id, awarded_by)
    values (p_member, ch.points, 'challenge', 'Completed: ' || ch.title, ch.id, p_by);
  return true;
end $$;
revoke execute on function public.complete_challenge_internal(bigint, uuid, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------- member actions

-- Self check-in with the front-desk code shown on the TV board.
create or replace function public.check_in(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_me uuid := auth.uid();
  v_loc text;
  v_today date := public.gym_today();
  v_rule int;
  v_streak int;
  v_bonus int := 0;
  v_done text[] := '{}';
  ch public.challenges;
begin
  if v_me is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from public.profiles where id = v_me and accepted_terms_at is not null) then
    raise exception 'Finish setting up your profile first';
  end if;

  select location_id into v_loc from public.checkin_codes
   where day = v_today and code = upper(trim(p_code));
  if v_loc is null then raise exception 'That check-in code is not valid today'; end if;

  insert into public.checkins (member_id, location_id, day) values (v_me, v_loc, v_today)
    on conflict (member_id, day) do nothing;
  if not found then
    return json_build_object('ok', true, 'already', true, 'points', 0,
                             'streak', public.member_streak(v_me));
  end if;

  select points into v_rule from public.point_rules where kind = 'checkin' and enabled;
  if v_rule is not null then
    insert into public.point_events (member_id, points, kind, note)
      values (v_me, v_rule, 'checkin', 'Checked in at ' || (select name from public.locations where id = v_loc));
  end if;

  v_streak := public.member_streak(v_me);
  if v_streak > 0 and v_streak % 7 = 0 then
    select points into v_bonus from public.point_rules where kind = 'streak_bonus' and enabled;
    if v_bonus is not null then
      insert into public.point_events (member_id, points, kind, note)
        values (v_me, v_bonus, 'streak_bonus', v_streak || '-day streak');
    end if;
  end if;

  for ch in select * from public.challenges
             where status = 'published' and metric = 'checkins'
               and v_today between starts_on and ends_on loop
    if public.challenge_applies(ch, v_me)
       and public.challenge_progress(ch, v_me) >= ch.target
       and public.complete_challenge_internal(ch.id, v_me, null) then
      v_done := v_done || ch.title;
    end if;
  end loop;

  return json_build_object('ok', true, 'already', false,
    'points', coalesce(v_rule, 0) + coalesce(v_bonus, 0),
    'streak', v_streak, 'completed', v_done);
end $$;

-- Everything the member dashboard needs in one round trip.
create or replace function public.my_summary() returns json
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where id = auth.uid()),
  totals as (
    select p.id, coalesce(sum(e.points), 0)::int as pts
    from public.profiles p left join public.point_events e on e.member_id = p.id
    where p.accepted_terms_at is not null and p.role <> 'kiosk'
      and (p.approved or p.id = auth.uid())
    group by p.id
  )
  select json_build_object(
    'profile', (select row_to_json(me) from me),
    'points', coalesce((select pts from totals where id = auth.uid()), 0),
    'rank', (select count(*) + 1 from totals
              where pts > coalesce((select pts from totals where id = auth.uid()), 0)),
    'members', (select count(*) from totals),
    'streak', public.member_streak(auth.uid()),
    'checkins_total', (select count(*) from public.checkins where member_id = auth.uid()),
    'checked_in_today', exists (select 1 from public.checkins
                                 where member_id = auth.uid() and day = public.gym_today()),
    'recent', coalesce((select json_agg(r) from (
        select points, kind, note, created_at from public.point_events
         where member_id = auth.uid() order by created_at desc limit 8) r), '[]'::json),
    'challenges', coalesce((select json_agg(c) from (
        select ch.id, ch.title, ch.description, ch.audience, ch.location_id, ch.target, ch.points,
               ch.starts_on, ch.ends_on, ch.metric,
               public.challenge_progress(ch, auth.uid()) as progress
          from public.challenges ch
         where ch.status = 'published' and ch.ends_on >= public.gym_today()
           and public.challenge_applies(ch, auth.uid())
         order by ch.ends_on) c), '[]'::json)
  )
$$;

-- ---------------------------------------------------------------- leaderboards (TV + app)

-- Signed-out callers and kiosk (TV) accounts only see members who opted in to the TV board.
-- p_period: 'all' or 'month'. p_program: null, or 'dojo' for the Dojo board.
create or replace function public.leaderboard(p_location text default null, p_period text default 'all',
                                              p_limit int default 10, p_program text default null)
returns table (rank int, display_name text, avatar_url text, location_id text, points int,
               streak int, belt text, stripes int, program text, is_me boolean)
language sql stable security definer set search_path = public as $$
  with scored as (
    select p.*, coalesce(sum(e.points) filter (
             where p_period = 'all'
                or e.created_at >= date_trunc('month', now() at time zone 'America/Los_Angeles')
                                   at time zone 'America/Los_Angeles'), 0)::int as pts
      from public.profiles p
      left join public.point_events e on e.member_id = p.id
     where p.accepted_terms_at is not null and p.role in ('member', 'trainer', 'admin')
       and p.approved
       and (auth.uid() is null
            or exists (select 1 from public.profiles me where me.id = auth.uid()
                        and (me.approved or me.role in ('trainer', 'admin', 'kiosk'))))
       and (p_location is null or p.location_id = p_location)
       and (p_program is null or p.program in (p_program, 'both'))
       and (coalesce(public.my_role(), 'kiosk') <> 'kiosk' or p.show_on_board)
     group by p.id
  )
  select (rank() over (order by pts desc))::int, display_name, avatar_url, location_id, pts,
         public.member_streak(id), belt, stripes, program, id = auth.uid()
    from scored
   order by pts desc, display_name
   limit least(greatest(p_limit, 1), 50)
$$;

create or replace function public.location_standings(p_period text default 'month')
returns table (location_id text, name text, members int, points int)
language sql stable security definer set search_path = public as $$
  select l.id, l.name,
         (select count(*)::int from public.profiles p
           where p.location_id = l.id and p.accepted_terms_at is not null and p.role <> 'kiosk'
             and p.approved),
         coalesce((select sum(e.points)::int from public.point_events e
                     join public.profiles p on p.id = e.member_id
                    where p.location_id = l.id
                      and p.approved
                      and (p_period = 'all'
                           or e.created_at >= date_trunc('month', now() at time zone 'America/Los_Angeles')
                                              at time zone 'America/Los_Angeles')), 0)
    from public.locations l
   order by 4 desc, l.sort_order
$$;

-- Recent wins for the TV "Shoutouts" slide (opted-in members only, last 7 days).
create or replace function public.shoutouts(p_limit int default 5)
returns table (display_name text, avatar_url text, location_id text, belt text,
               title text, points int, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select * from (
    select p.display_name, p.avatar_url, p.location_id, p.belt,
           case e.kind
             when 'challenge'    then 'finished ' || replace(e.note, 'Completed: ', '')
             when 'streak_bonus' then 'locked in a ' || e.note
             when 'pr'           then 'hit a new PR' || coalesce(': ' || e.note, '')
             when 'referral'     then 'brought a friend to train'
             else coalesce(e.note, 'earned points') end,
           e.points, e.created_at
      from public.point_events e join public.profiles p on p.id = e.member_id
     where e.kind <> 'checkin' and e.created_at > now() - interval '7 days'
       and p.approved
       and (coalesce(public.my_role(), 'kiosk') <> 'kiosk' or p.show_on_board)
    union all
    select p.display_name, p.avatar_url, p.location_id, b.belt,
           'earned ' || initcap(b.belt) || ' Belt' || case when b.stripes > 0 then ', ' || b.stripes || ' stripe' || case when b.stripes > 1 then 's' else '' end else '' end,
           0, b.created_at
      from public.belt_promotions b join public.profiles p on p.id = b.member_id
     where b.created_at > now() - interval '7 days'
       and p.approved
       and (coalesce(public.my_role(), 'kiosk') <> 'kiosk' or p.show_on_board)
  ) s order by created_at desc limit least(greatest(p_limit, 1), 20)
$$;

-- ---------------------------------------------------------------- staff + kiosk actions

-- Today's front-desk code for a location. Only trainers, admins and kiosk (TV) accounts.
create or replace function public.get_checkin_code(p_location text) returns text
language plpgsql security definer set search_path = public as $$
declare v_code text;
begin
  if coalesce(public.my_role(), '') not in ('trainer', 'admin', 'kiosk') then
    raise exception 'Not allowed';
  end if;
  insert into public.checkin_codes (location_id, day, code)
    values (p_location, public.gym_today(),
            upper(substr(translate(encode(gen_random_bytes(9), 'base64'), '+/=0O1IL', ''), 1, 6)))
    on conflict do nothing;
  select code into v_code from public.checkin_codes where location_id = p_location and day = public.gym_today();
  return v_code;
end $$;

create or replace function public.award_points(p_member uuid, p_kind text, p_points int default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v_pts int;
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  v_pts := coalesce(p_points, (select points from public.point_rules where kind = p_kind));
  if v_pts is null or v_pts not between -1000 and 1000 then raise exception 'Invalid points'; end if;
  insert into public.point_events (member_id, points, kind, note, awarded_by)
    values (p_member, v_pts, p_kind, p_note, auth.uid());
end $$;

create or replace function public.promote_belt(p_member uuid, p_belt text, p_stripes int)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  update public.profiles set belt = p_belt, stripes = p_stripes,
         program = case when program = 'strength' then 'both' else program end
   where id = p_member;
  insert into public.belt_promotions (member_id, belt, stripes, promoted_by)
    values (p_member, p_belt, p_stripes, auth.uid());
end $$;

create or replace function public.complete_challenge(p_challenge bigint, p_member uuid)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  return public.complete_challenge_internal(p_challenge, p_member, auth.uid());
end $$;

create or replace function public.approve_member(p_member uuid, p_approved boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  update public.profiles
     set approved = p_approved,
         approved_by = case when p_approved then auth.uid() end,
         approved_at = case when p_approved then now() end
   where id = p_member;
end $$;

create or replace function public.set_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'Admins only'; end if;
  update public.profiles
     set role = p_role,
         approved = approved or p_role in ('trainer', 'admin'),
         approved_at = coalesce(approved_at, case when p_role in ('trainer', 'admin') then now() end),
         approved_by = coalesce(approved_by, case when p_role in ('trainer', 'admin') then auth.uid() end)
   where id = p_member;
end $$;

-- Trainer console roster: everyone, with points, streak, last visit.
create or replace function public.roster()
returns table (id uuid, display_name text, avatar_url text, location_id text, program text,
               belt text, stripes int, role text, requested_role text, approved boolean, points int, streak int,
               last_checkin date, joined timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  return query
    select p.id, p.display_name, p.avatar_url, p.location_id, p.program, p.belt, p.stripes, p.role,
           p.requested_role, p.approved,
           coalesce((select sum(e.points)::int from public.point_events e where e.member_id = p.id), 0),
           public.member_streak(p.id),
           (select max(c.day) from public.checkins c where c.member_id = p.id),
           p.created_at
      from public.profiles p
     where p.accepted_terms_at is not null and p.role <> 'kiosk'
     order by p.approved, 11 desc;
end $$;

create or replace function public.weekly_checkins(p_weeks int default 8)
returns table (week_start date, checkins int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  return query
    select w::date, (select count(*)::int from public.checkins c
                      where c.day >= w::date and c.day < w::date + 7)
      from generate_series(date_trunc('week', public.gym_today()::timestamp) - ((p_weeks - 1) || ' weeks')::interval,
                           date_trunc('week', public.gym_today()::timestamp), interval '1 week') w;
end $$;

-- ---------------------------------------------------------------- grants

-- Table access for the Data API. Spelled out so this works whether or not the
-- project grants new tables to the API automatically. Row level security above
-- still decides which rows each person sees or changes.
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
grant update on public.point_rules to authenticated;
grant insert, update, delete on public.challenges to authenticated;
grant usage on all sequences in schema public to authenticated;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.leaderboard(text, text, int, text),
                          public.location_standings(text),
                          public.shoutouts(int)
  to anon, authenticated;
grant execute on function public.check_in(text), public.my_summary(), public.get_checkin_code(text),
                          public.award_points(uuid, text, int, text), public.promote_belt(uuid, text, int),
                          public.complete_challenge(bigint, uuid), public.set_role(uuid, text),
                          public.approve_member(uuid, boolean),
                          public.roster(), public.weekly_checkins(int),
                          public.is_staff(), public.my_role(), public.gym_today(),
                          public.member_streak(uuid)
  to authenticated;
-- RLS policies call this, so signed-out visitors need it too.
grant execute on function public.is_staff() to anon;

-- ---------------------------------------------------------------- avatar photos

insert into storage.buckets (id, name, public) values ('avatars', 'avatars', true)
  on conflict (id) do nothing;

create policy "avatar upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
-- Uploads read back their own file, so members need select on their own folder too.
create policy "avatar read own" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar replace own" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatar delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
