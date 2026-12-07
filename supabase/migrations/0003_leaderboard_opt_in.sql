-- Thunder Charge: the leaderboard is opt-in.
-- Run in the Supabase SQL editor after 0001 and 0002. Safe to run more than once.
--
-- profiles.approved now means "on the leaderboard". It stays off until the member
-- asks to join (leaderboard_requested) and a trainer or admin turns it on, or a
-- trainer turns it on directly. Members can leave the board any time; trainers and
-- admins can switch anyone on or off. Being a trainer or admin no longer puts you
-- on the board. Rank only counts members on the board who have earned points.

alter table public.profiles add column if not exists leaderboard_requested boolean not null default false;
alter table public.profiles add column if not exists leaderboard_requested_at timestamptz;

-- Member: ask to join the board (true) or leave it (false).
create or replace function public.set_my_leaderboard(p_join boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_on boolean;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select approved into v_on from public.profiles where id = auth.uid();
  if p_join then
    if v_on then return 'on'; end if;
    update public.profiles set leaderboard_requested = true, leaderboard_requested_at = now()
     where id = auth.uid();
    return 'requested';
  end if;
  update public.profiles
     set approved = false, approved_by = null, approved_at = null,
         leaderboard_requested = false, leaderboard_requested_at = null
   where id = auth.uid();
  return 'off';
end $$;

-- Trainer/admin: switch a member's leaderboard on or off. Clears any open request.
create or replace function public.approve_member(p_member uuid, p_approved boolean default true)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  update public.profiles
     set approved = p_approved,
         approved_by = case when p_approved then auth.uid() end,
         approved_at = case when p_approved then now() end,
         leaderboard_requested = false,
         leaderboard_requested_at = null
   where id = p_member;
end $$;

-- Admin: change a role (this also settles a trainer sign-up request).
-- No longer puts trainers or admins on the board.
create or replace function public.set_role(p_member uuid, p_role text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'Admins only'; end if;
  update public.profiles set role = p_role, requested_role = 'member' where id = p_member;
end $$;

-- Rank is only given to members on the board with points; otherwise null.
create or replace function public.my_summary() returns json
language sql stable security definer set search_path = public as $$
  with me as (select * from public.profiles where id = auth.uid()),
  totals as (
    select p.id, coalesce(sum(e.points), 0)::int as pts
    from public.profiles p left join public.point_events e on e.member_id = p.id
    where p.accepted_terms_at is not null and p.role <> 'kiosk'
      and (p.approved or p.id = auth.uid())
    group by p.id
  ),
  board as (select t.* from totals t join public.profiles p on p.id = t.id where p.approved and t.pts > 0),
  mine as (select coalesce((select pts from totals where id = auth.uid()), 0) as pts)
  select json_build_object(
    'profile', (select row_to_json(me) from me),
    'points', (select pts from mine),
    'rank', case when exists (select 1 from board where id = auth.uid())
                 then (select count(*) + 1 from board where pts > (select pts from mine)) end,
    'members', (select count(*) from board),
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

-- Board rows: members who are on the board and have points in the period.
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
   where pts > 0
   order by pts desc, display_name
   limit least(greatest(p_limit, 1), 50)
$$;

-- Trainer console roster now says who asked to join the board.
drop function if exists public.roster();
create function public.roster()
returns table (id uuid, display_name text, avatar_url text, location_id text, program text,
               belt text, stripes int, role text, requested_role text, approved boolean,
               leaderboard_requested boolean, points int, streak int,
               last_checkin date, joined timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'Trainers only'; end if;
  return query
    select p.id, p.display_name, p.avatar_url, p.location_id, p.program, p.belt, p.stripes, p.role,
           p.requested_role, p.approved, p.leaderboard_requested,
           coalesce((select sum(e.points)::int from public.point_events e where e.member_id = p.id), 0),
           public.member_streak(p.id),
           (select max(c.day) from public.checkins c where c.member_id = p.id),
           p.created_at
      from public.profiles p
     where p.accepted_terms_at is not null and p.role <> 'kiosk'
     order by p.leaderboard_requested desc, 12 desc;
end $$;

revoke execute on function public.set_my_leaderboard(boolean), public.roster() from public, anon;
grant execute on function public.set_my_leaderboard(boolean), public.roster(),
  public.approve_member(uuid, boolean), public.set_role(uuid, text), public.my_summary()
  to authenticated;
grant execute on function public.leaderboard(text, text, int, text) to anon, authenticated;
