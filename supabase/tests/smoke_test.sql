-- Smoke test for the schema on a plain local Postgres (no Supabase needed):
--   psql -d t -f supabase/tests/local_auth_stub.sql -f supabase/migrations/0001_thunder_charge.sql
--   psql -d t -f supabase/tests/smoke_test.sql
-- Lines marked "expect error" should print an ERROR.
\set ON_ERROR_STOP 0
insert into auth.users (id,email) values
 ('00000000-0000-0000-0000-00000000000a','admin@x'),('00000000-0000-0000-0000-00000000000b','m1@x'),
 ('00000000-0000-0000-0000-00000000000c','m2@x'),('00000000-0000-0000-0000-00000000000d','kiosk@x');
update profiles set role='admin', display_name='Shane M.', location_id='livermore', accepted_terms_at=now(), is_adult=true where id='00000000-0000-0000-0000-00000000000a';
update profiles set role='kiosk', display_name='TV Livermore', location_id='livermore', accepted_terms_at=now() where id='00000000-0000-0000-0000-00000000000d';
-- member 1 onboards themselves
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b';
update profiles set display_name='Josh', location_id='livermore', accepted_terms_at=now(), is_adult=true, show_on_board=true where id=auth.uid();
\echo -- expect error: member sets own role
update profiles set role='admin' where id=auth.uid();
\echo -- expect error: member inserts points
insert into point_events(member_id,points,kind) values (auth.uid(),9999,'x');
\echo -- expect error: member reads code
select get_checkin_code('livermore');
select * from checkin_codes;
\echo -- member 2 no onboarding: profile visible to self only
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
select count(*) as visible_profiles from profiles;
-- kiosk gets code
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000d';
select get_checkin_code('livermore') as code \gset
\echo code :code
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
\echo -- expect error: not onboarded
select check_in(:'code');
-- admin creates challenge target 1
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';
insert into challenges(title,target,points,ends_on,created_by) values ('First Visit',1,100,current_date+30,auth.uid());
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b';
\echo -- expect error: bad code
select check_in('ZZZZZZ');
select check_in(lower(:'code'));
select check_in(:'code');
select my_summary();
\echo -- member sees only own points
select count(*) from point_events;
reset role;
-- fake history: 6 prior consecutive days for Josh
insert into checkins(member_id,location_id,day) select '00000000-0000-0000-0000-00000000000b','livermore', gym_today()-g from generate_series(1,6) g;
delete from checkins where member_id='00000000-0000-0000-0000-00000000000b' and day=gym_today();
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b';
select check_in(:'code') as streak_day7;
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';
select award_points('00000000-0000-0000-0000-00000000000b','pr',null,'Back squat 315');
select promote_belt('00000000-0000-0000-0000-00000000000b','blue',2);
select * from roster();
select * from weekly_checkins(3);
\echo -- anon TV views
reset role; set role anon; reset request.jwt.claim.sub;
select * from leaderboard();
select * from location_standings();
select * from shoutouts();
select title from challenges;
\echo -- expect errors/empty for anon
select count(*) from profiles;
select my_summary();
select get_checkin_code('livermore');
select set_role('00000000-0000-0000-0000-00000000000b','admin');
reset role; set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000b';
\echo -- expect error member set_role / roster
select set_role(auth.uid(),'admin');
select * from roster();
select * from leaderboard('livermore','month',10,'dojo');
\echo -- approval: unapproved member m2 onboards, cannot see board, is not on it
reset role; set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
update profiles set display_name='Newbie', location_id='newark', accepted_terms_at=now(), is_adult=true, show_on_board=true where id=auth.uid();
select count(*) as should_be_0 from leaderboard();
\echo -- expect error: member approves self
select approve_member(auth.uid());
update profiles set approved=true where id=auth.uid();
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000a';
select display_name, approved from roster();
select approve_member('00000000-0000-0000-0000-00000000000c');
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
select count(*) as should_be_1_josh_unapproved_so_only_newbie from leaderboard();
\echo -- kiosk TV sees only opted-in members: Newbie opted in, so 1 row; then opt out -> 0
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000d';
select count(*) as kiosk_sees_1 from leaderboard();
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000c';
update profiles set show_on_board=false where id=auth.uid();
select count(*) as member_still_sees_1 from leaderboard();
set request.jwt.claim.sub='00000000-0000-0000-0000-00000000000d';
select count(*) as kiosk_sees_0 from leaderboard();
reset role; set role anon; reset request.jwt.claim.sub;
select count(*) as anon_sees_0 from leaderboard();
