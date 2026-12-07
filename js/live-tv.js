// Live mode for thundercharge/tv-signage.html.
// Demo mode (no Supabase config, or ?demo=1): does nothing.
// Live mode: every slide is filled from the database and refreshed each minute.
//
// TV URL options:
//   ?loc=livermore|newark|sanjose   which gym this screen is in (default livermore)
//   ?setup=1                        sign this screen in with its kiosk account, so it
//                                   can show the daily check-in QR (one time per TV)
import { isLive, supa, rpc, LOCATIONS, esc, fmt, avatarInner, timeAgo, shortDate, levelFor, tierFor } from './thunder.js';


const params = new URLSearchParams(location.search);
const LOC = LOCATIONS[params.get('loc')] ? params.get('loc') : 'livermore';
const PHOTOS = ['../assets/img/photo-e91476c8.jpg', '../assets/img/photo-b8f7e2a6.jpg', '../assets/img/photo-130f350d.jpg'];
const $ = (s, r = document) => r.querySelector(s);
const appUrl = (page) => new URL(page, location.href).href;
const levelPill = (pts) => { const lv = levelFor(pts); return `<span class="shout-level tier-${tierFor(lv).key}">LV ${lv}</span>`; };

let qrcode = null;
let kiosk = false;

async function start() {
  const sb = await supa();
  const { data: { session } } = await sb.auth.getSession();
  if (params.has('setup') && !session) return showSetup();
  if (session) {
    const role = await rpc('my_role');
    kiosk = ['kiosk', 'trainer', 'admin'].includes(role);
  }
  qrcode = (await import('https://cdn.jsdelivr.net/npm/qrcode-generator@2.0.4/dist/qrcode.mjs')).default;
  await refresh();
  setInterval(() => refresh().catch(console.error), 60 * 1000);
}

async function refresh() {
  await Promise.all([renderJoin(), renderChallenges(), renderTop(), renderLocations(), renderShoutouts()]);
}

// ----- Slide 1: one QR for everyone. Members check in; new people get sent
// through sign-up first and land back on the check-in automatically.
async function renderJoin() {
  let url = appUrl(`join.html?loc=${LOC}`);
  let caption = 'Scan to join <strong>Thunder Charge</strong>';
  if (kiosk) {
    const code = await rpc('get_checkin_code', { p_location: LOC });
    url = appUrl(`checkin.html?code=${encodeURIComponent(code)}`);
    caption = `Scan to join or check in &middot; code <strong>${esc(code)}</strong>`;
  }
  const q = qrcode(0, 'M'); q.addData(url); q.make();
  const frame = $('.join-qr-frame');
  if (frame.dataset.url !== url) {
    frame.dataset.url = url;
    frame.innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    const svg = $('svg', frame); svg.style.width = '100%'; svg.style.height = '100%'; svg.style.borderRadius = '14px'; svg.style.background = '#fff';
  }
  $('.join-qr-caption').innerHTML = caption;
}

async function renderChallenges() {
  const sb = await supa();
  const today = new Date().toISOString().slice(0, 10);
  const { data } = await sb.from('challenges').select('*').eq('status', 'published').gte('ends_on', today).order('ends_on').limit(2);
  const grid = $('.chal-grid');
  if (!data?.length) {
    grid.innerHTML = `<div class="chal-card"><img class="chal-bg" src="${PHOTOS[0]}" alt=""><div class="chal-scrim"></div>
      <div class="chal-content"><div class="chal-tag">Coming Soon</div><div class="chal-name">New challenges dropping soon</div>
      <div class="chal-desc">Ask a trainer what's next.</div></div></div>`;
    return;
  }
  grid.innerHTML = data.map((c, i) => {
    const start = new Date(c.starts_on + 'T00:00:00'), end = new Date(c.ends_on + 'T23:59:59');
    const pct = Math.max(0, Math.min(100, Math.round(((Date.now() - start) / (end - start)) * 100)));
    const daysLeft = Math.max(0, Math.ceil((end - Date.now()) / 864e5));
    const tag = c.audience === 'new_members' ? 'New Members' : c.location_id ? LOCATIONS[c.location_id] : 'Gym-Wide';
    return `<div class="chal-card"><img class="chal-bg" src="${PHOTOS[i % PHOTOS.length]}" alt=""><div class="chal-scrim"></div>
      <div class="chal-content"><div class="chal-tag">${esc(tag)}</div><div class="chal-name">${esc(c.title)}</div>
      <div class="chal-desc">${esc(c.description || `Check in ${c.target} times by ${shortDate(c.ends_on)}`)}</div>
      <div class="chal-track"><div class="chal-fill" style="width:${pct}%"></div></div>
      <div class="chal-foot"><span>${daysLeft} day${daysLeft === 1 ? '' : 's'} left</span><b>+${c.points} pts on completion</b></div></div></div>`;
  }).join('');
}

async function renderTop() {
  const rows = await rpc('leaderboard', { p_location: null, p_period: 'month', p_limit: 9 });
  const cards = { 1: $('.podium-card.p1'), 2: $('.podium-card.p2'), 3: $('.podium-card.p3') };
  for (const n of [1, 2, 3]) {
    const r = rows[n - 1];
    const c = cards[n];
    c.style.visibility = r ? '' : 'hidden';
    if (!r) continue;
    $('.podium-av', c).innerHTML = avatarInner(r.display_name, r.avatar_url);
    $('.podium-name', c).textContent = r.display_name;
    $('.podium-meta', c).innerHTML = `${r.streak}-day streak &middot; ${esc(LOCATIONS[r.location_id] || '')}`;
    $('.podium-pts', c).textContent = fmt(r.points);
  }
  $('.remaining-list').innerHTML = rows.slice(3).map((r, i) => `
    <div class="lb-row${i === rows.length - 4 && rows.length === 9 ? ' lb-teaser' : ''}"><div class="lb-rank">${r.rank}</div>
      <div class="lb-av">${avatarInner(r.display_name, r.avatar_url)}</div>
      <div class="lb-info"><div class="lb-name">${esc(r.display_name)}</div><div class="lb-streak">${r.streak}-day streak &middot; ${esc(LOCATIONS[r.location_id] || '')}</div></div>
      <div class="lb-pts">${fmt(r.points)}</div></div>`).join('');
}

async function renderLocations() {
  const locs = await rpc('location_standings', { p_period: 'month' });
  const top = Math.max(1, ...locs.map((l) => l.points));
  const photo = { livermore: PHOTOS[1], newark: PHOTOS[2], sanjose: PHOTOS[0] };
  $('.loc-grid').innerHTML = locs.map((l, i) => `
    <div class="loc-card" style="--loc-c:var(--loc-${l.location_id})">
      <img class="loc-bg" src="${photo[l.location_id] || PHOTOS[0]}" alt=""><div class="loc-scrim"></div>
      <div class="loc-content"><div class="loc-rank">#${i + 1} This Month</div><div class="loc-name">${esc(l.name)}</div>
      <div class="loc-members">${l.members} Active Member${l.members === 1 ? '' : 's'}</div><div class="loc-pts">${fmt(l.points)}</div>
      <div class="loc-bar-track"><div class="loc-bar-fill" style="width:${Math.round((l.points / top) * 100)}%"></div></div></div></div>`).join('');
}

async function renderShoutouts() {
  const rows = await rpc('shoutouts', { p_limit: 5 });
  const list = $('.shout-list');
  const badge = $('.shout-badge')?.outerHTML || '';
  list.innerHTML = rows.length ? rows.map((r) => `
    <div class="shout-row">
      <div class="shout-av"><div class="shout-av-inner">${avatarInner(r.display_name, r.avatar_url)}</div>${badge}</div>
      <div class="shout-main"><div class="shout-title">${esc(r.display_name)} ${esc(r.title)}</div>
        <div class="shout-sub">${esc(LOCATIONS[r.location_id] || '')}${r.points ? ` &middot; +${r.points} pts` : ''}</div></div>
      <div class="shout-stats"></div>
      <div class="shout-when">${timeAgo(r.created_at)}</div>
    </div>`).join('')
    : '<div class="shout-row"><div class="shout-main"><div class="shout-title">Your win could be up here.</div><div class="shout-sub">PRs, streaks and finished challenges show up here all week.</div></div></div>';
}

// One-time TV setup: sign in with the kiosk account an admin created in Supabase.
function showSetup() {
  document.body.insertAdjacentHTML('beforeend', `
    <form id="kiosk" style="position:fixed;inset:0;z-index:999;background:rgba(0,0,0,.92);display:flex;flex-direction:column;gap:12px;align-items:center;justify-content:center;font-family:Inter,sans-serif;color:#fff">
      <div style="font-size:28px;font-weight:700">Set up this TV</div>
      <div style="color:#b3aa9d">Sign in with the gym's kiosk account. This TV stays signed in.</div>
      <input name="email" type="email" placeholder="kiosk email" required style="font-size:20px;padding:12px;width:360px">
      <input name="password" type="password" placeholder="password" required style="font-size:20px;padding:12px;width:360px">
      <button style="font-size:20px;padding:12px 30px">Sign in</button><div id="kiosk-msg" style="color:#ff6b6b"></div>
    </form>`);
  $('#kiosk').addEventListener('submit', async (e) => {
    e.preventDefault();
    const sb = await supa();
    const { error } = await sb.auth.signInWithPassword({ email: e.target.email.value, password: e.target.password.value });
    if (error) { $('#kiosk-msg').textContent = error.message; return; }
    params.delete('setup');
    location.replace(location.pathname + (params.toString() ? '?' + params : ''));
  });
}

// Last, so every const above is initialized before start() runs.
if (isLive()) start();
