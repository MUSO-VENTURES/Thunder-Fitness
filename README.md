# Thunder Fitness

Concept mockups built for the Thunder Fitness pitch (Livermore / Newark / San Jose).

## ThunderCharge

A gamified member and trainer app: check in, earn points, climb the leaderboard, unlock exclusive gear.

- **Landing page** — `index.html`
- **Member/trainer app** — `thundercharge/member-app.html`
- **TV signage board** — `thundercharge/tv-signage.html`
  Rotating leaderboard display for gym monitors. Responsive for both landscape and portrait TVs, and includes a "Join the Movement" panel with a scannable QR code linking to the member app.

## Live beta

The app runs in two modes. With no Supabase keys in `js/config.js` (or with `?demo=1` on any page) it shows the pitch demo data. With keys, it runs the live beta: email sign-in, QR join and check-in, trainer approval for the leaderboard, challenges and a live TV board. Setup steps: [docs/LIVE-BETA-SETUP.md](docs/LIVE-BETA-SETUP.md). Database schema: `supabase/migrations/`.

Served live via GitHub Pages at https://muso-ventures.github.io/Thunder-Fitness/

---
Built by MUSO VENTURES.
