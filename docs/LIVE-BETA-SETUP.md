# Thunder Charge live beta: setup

Until step 4 is done, the site stays exactly as it is today (demo data). Any page
can still be opened in demo mode with `?demo=1`, for example
`thundercharge/member-app.html?demo=1` for pitch meetings.

## 1. Create the Supabase project (about 10 minutes)

1. Sign up at [supabase.com](https://supabase.com) and create a project (free tier is fine for the beta). Pick the **West US** region.
2. Open **SQL Editor**, paste the whole of `supabase/migrations/0001_thunder_charge.sql`, and run it.

## 2. Sign-in emails

Supabase's built-in email only delivers to your own Supabase team, at about 2 emails an hour,
so members can't sign up until you connect a real email sender.

1. Create a free account with an email sender such as [Resend](https://resend.com) or [Brevo](https://www.brevo.com), and verify a sending domain (for example `mail.thunderfitness...`).
2. In Supabase, go to **Authentication > Emails > SMTP Settings**, turn on custom SMTP, and paste the sender's SMTP details.
3. Under **Authentication > Rate Limits**, raise the email limit if you expect more than 30 sign-ups an hour (for a launch day, say).
4. Optional: in **Authentication > Emails > Templates**, edit the "Magic Link" email to say "Thunder Charge".

## 3. Allowed sign-in URLs

**Authentication > URL Configuration**:

- Site URL: `https://muso-ventures.github.io/Thunder-Fitness/thundercharge/member-app.html`
- Redirect URLs: add `https://muso-ventures.github.io/Thunder-Fitness/**`

## 4. Connect the site

**Project Settings > API**: copy the Project URL and the `anon` public key into `js/config.js`.
The anon key is designed to be public; the database rules decide what each person can do.

## 5. Make yourself admin (use smusseau.ventures@gmail.com)

1. Open the live site's join page (`/thundercharge/join.html`), sign in with your email and finish your profile.
2. In the SQL Editor run (with your email):

```sql
update public.profiles set role = 'admin', approved = true
 where id = (select id from auth.users where email = 'YOUR EMAIL');
```

Trainers sign up with their own email at `thundercharge/join.html?role=trainer` (also linked from the home page). They show up under **Trainer View > Approve Members** with a "Trainer sign-up" tag, and an admin taps **Approve as trainer**.

## 6. Set up each gym TV

1. In **Authentication > Users > Add user**, create one user per TV (for example `tv-livermore@...`) with a password, and tick "Auto confirm".
2. Make it a kiosk account:

```sql
update public.profiles set role = 'kiosk', display_name = 'TV Livermore', location_id = 'livermore',
       accepted_terms_at = now()
 where id = (select id from auth.users where email = 'tv-livermore@...');
```

3. On the TV browser open
   `https://muso-ventures.github.io/Thunder-Fitness/thundercharge/tv-signage.html?loc=livermore&setup=1`
   and sign in once. Use `loc=newark` or `loc=sanjose` for the other gyms.

The TV then shows a QR code with that day's check-in code. Members scan it to check in;
new people who scan it are walked through sign-up first and checked in at the end.
Without the kiosk sign-in, the TV still shows the live leaderboards and a sign-up QR.

## Check in by location

Run `supabase/migrations/0002_location_checkin.sql` after the first script. Then an admin stands
inside each gym, opens **Trainer View > Gym Locations** and taps that gym's button once. Members
within about 150 m of a saved gym can tap **I'm at the gym, check me in** instead of scanning the TV.

## Opt-in leaderboard

Run `supabase/migrations/0003_leaderboard_opt_in.sql` after 0002. Everyone starts off the
leaderboard. A member taps **Join the leaderboard**, the request shows under **Trainer View >
Requests**, and a trainer or admin taps **Add to board**. The switch next to each name in the
Member Directory turns anyone on or off, and members can leave the board themselves. Rank and the
Podium Finish trophy only show for members on the board who have earned points.

## How it works for members

1. Scan the QR on the TV (or use the links on the home page), then sign in with an emailed link or with an email and password. People stay signed in on their phone until they tap Sign out.
2. Set up a profile (name, home gym, optional photo, TV board opt-in, 18+ and terms).
3. Check in each visit by scanning the TV QR (+10 points, +20 bonus every 7-day streak).
4. A trainer approves them in **Trainer View > Approve Members**. That unlocks the leaderboard.

## How it works for trainers

Trainer View (only visible to trainer and admin accounts):

- **Approve Members**: unlocks the leaderboard for new sign-ups.
- **Award Points**: PRs, workouts, referrals, using the values in Point Rules.
- **Create a Challenge**: counts check-ins between today and the end date, and awards the points automatically when someone hits the target.
- **Point Rules**: edit point values or switch rules off.
- **Today's Check-in Code**: for members who can't scan the TV.
- Engagement chart, Roster Watchlist (no visit in 7+ days, or on a streak) and the Member Directory.

## Not in this phase

- Dojo (belts, combat challenges): Phase 2. Still visible in demo mode.
- Automatic points from PushPress: Phase 2.
- Installable home-screen app and notifications: Phase 2.
