-- Check in by being at the gym (phone location), as an alternative to the TV code.
-- Each gym's spot is set once by an admin standing in the gym (Trainer View).

alter table public.locations
  add column if not exists lat double precision,
  add column if not exists lng double precision,
  add column if not exists radius_m int not null default 150 check (radius_m between 30 and 1000);

-- Shared check-in logic (points, streak bonus, challenges). Not callable directly.
create or replace function public.record_check_in(p_member uuid, p_loc text) returns json
language plpgsql security definer set search_path = public as $$
declare
  v_today date := public.gym_today();
  v_rule int;
  v_streak int;
  v_bonus int := 0;
  v_done text[] := '{}';
  ch public.challenges;
begin
  if not exists (select 1 from public.profiles where id = p_member and accepted_terms_at is not null) then
    raise exception 'Finish setting up your profile first';
  end if;

  insert into public.checkins (member_id, location_id, day) values (p_member, p_loc, v_today)
    on conflict (member_id, day) do nothing;
  if not found then
    return json_build_object('ok', true, 'already', true, 'points', 0,
                             'streak', public.member_streak(p_member));
  end if;

  select points into v_rule from public.point_rules where kind = 'checkin' and enabled;
  if v_rule is not null then
    insert into public.point_events (member_id, points, kind, note)
      values (p_member, v_rule, 'checkin', 'Checked in at ' || (select name from public.locations where id = p_loc));
  end if;

  v_streak := public.member_streak(p_member);
  if v_streak > 0 and v_streak % 7 = 0 then
    select points into v_bonus from public.point_rules where kind = 'streak_bonus' and enabled;
    if v_bonus is not null then
      insert into public.point_events (member_id, points, kind, note)
        values (p_member, v_bonus, 'streak_bonus', v_streak || '-day streak');
    end if;
  end if;

  for ch in select * from public.challenges
             where status = 'published' and metric = 'checkins'
               and v_today between starts_on and ends_on loop
    if public.challenge_applies(ch, p_member)
       and public.challenge_progress(ch, p_member) >= ch.target
       and public.complete_challenge_internal(ch.id, p_member, null) then
      v_done := v_done || ch.title;
    end if;
  end loop;

  return json_build_object('ok', true, 'already', false, 'location', p_loc,
    'points', coalesce(v_rule, 0) + coalesce(v_bonus, 0),
    'streak', v_streak, 'completed', v_done);
end $$;
revoke execute on function public.record_check_in(uuid, text) from public, anon, authenticated;

-- Check in with the TV / front-desk code (same behavior as before).
create or replace function public.check_in(p_code text) returns json
language plpgsql security definer set search_path = public as $$
declare v_loc text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select location_id into v_loc from public.checkin_codes
   where day = public.gym_today() and code = upper(trim(p_code));
  if v_loc is null then raise exception 'That check-in code is not valid today'; end if;
  return public.record_check_in(auth.uid(), v_loc);
end $$;

-- Distance in meters between two points.
create or replace function public.meters_between(lat1 double precision, lng1 double precision,
                                                 lat2 double precision, lng2 double precision)
returns double precision language sql immutable as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)))
$$;

-- Check in by phone location. Allows for GPS error up to 100 m on top of the gym radius.
create or replace function public.check_in_here(p_lat double precision, p_lng double precision,
                                                p_accuracy double precision default 50)
returns json language plpgsql security definer set search_path = public as $$
declare v_loc text; v_dist double precision; v_slack double precision := least(greatest(coalesce(p_accuracy, 50), 0), 100);
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_lat is null or p_lng is null then raise exception 'Location not available'; end if;
  select id, public.meters_between(lat, lng, p_lat, p_lng) into v_loc, v_dist
    from public.locations where lat is not null
   order by public.meters_between(lat, lng, p_lat, p_lng) limit 1;
  if v_loc is null then raise exception 'Gym locations are not set up yet. Use the code on the TV.'; end if;
  if v_dist > (select radius_m from public.locations where id = v_loc) + v_slack then
    raise exception 'You don''t look like you''re at a Thunder gym yet (about % away). Use the code on the TV instead.',
      case when v_dist >= 1609 then round((v_dist / 1609.34)::numeric, 1) || ' miles' else round(v_dist)::int || ' m' end;
  end if;
  return public.record_check_in(auth.uid(), v_loc);
end $$;

-- Admin, standing in the gym: save this spot as the gym's location.
create or replace function public.set_location_coords(p_location text, p_lat double precision, p_lng double precision)
returns void language plpgsql security definer set search_path = public as $$
begin
  if coalesce(public.my_role(), '') <> 'admin' then raise exception 'Admins only'; end if;
  update public.locations set lat = p_lat, lng = p_lng where id = p_location;
end $$;

revoke execute on function public.check_in_here(double precision, double precision, double precision),
                           public.set_location_coords(text, double precision, double precision),
                           public.meters_between(double precision, double precision, double precision, double precision)
  from public, anon;
grant execute on function public.check_in(text),
                          public.check_in_here(double precision, double precision, double precision),
                          public.set_location_coords(text, double precision, double precision)
  to authenticated;
