// Live mode for thundercharge/member-app.html.
// In demo mode (no Supabase config, or ?demo=1) this file does nothing and the
// page shows the hardcoded pitch data. In live mode it signs the member in and
// re-renders each card from the database, reusing the page's own CSS classes.
import {
  isLive, supa, rpc, requireMember, levelFor, levelProgress, tierFor, LOCATIONS,
  esc, fmt, avatarInner, timeAgo, shortDate,
} from './thunder.js';


const ICON = {
  star: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l3 7h7l-5.5 4.5L18.5 21 12 16.5 5.5 21l2-7.5L2 9h7z"/></svg>',
  medal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="9" r="6"/><path d="M9 14.5L7 22l5-3 5 3-2-7.5"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
};
const PHOTOS = ['../assets/img/photo-e91476c8.jpg', '../assets/img/photo-b8f7e2a6.jpg', '../assets/img/photo-130f350d.jpg'];
const $ = (sel, root = document) => root.querySelector(sel);

function card(viewId, title) {
  return [...document.querySelectorAll(`#${viewId} .card`)]
    .find((c) => $('h2', c)?.textContent.trim() === title);
}
function setCard(el, title, meta, body) {
  el.className = 'card';
  el.innerHTML = `<div class="card-head"><h2>${esc(title)}</h2>${meta ? `<span class="meta">${meta}</span>` : ''}</div>${body}`;
}
const locClass = (loc) => `loc-${loc || 'livermore'}`;
const levelPill = (pts) => { const lv = levelFor(pts); return `<span class="level-pill tier-${tierFor(lv).key}">LV ${lv}</span>`; };

let me = null;

const CTA_CSS = `
  .checkin-cta{display:flex;align-items:center;gap:14px;margin:0 0 20px;padding:16px 18px;border-radius:var(--radius);
    text-decoration:none;color:var(--text);border:1px solid rgba(242,176,6,.35);
    background:linear-gradient(135deg,rgba(227,19,27,.22),rgba(242,176,6,.12)),var(--bg-elev);}
  .checkin-cta .cta-ico{flex:none;width:42px;height:42px;border-radius:50%;display:flex;align-items:center;justify-content:center;
    font-size:20px;background:linear-gradient(135deg,var(--accent),var(--accent-2));color:#0b0c0e;font-weight:800;}
  .checkin-cta .cta-text{flex:1;min-width:0;}
  .checkin-cta .cta-title{font-family:var(--font-display);font-weight:700;font-size:21px;line-height:1.2;}
  .checkin-cta .cta-sub{font-size:13px;color:var(--text-dim);margin-top:2px;line-height:1.4;}
  .checkin-cta .cta-btn{flex:none;padding:11px 20px;border-radius:100px;font-weight:700;font-size:14px;color:#0b0c0e;
    background:linear-gradient(135deg,var(--accent),var(--accent-2));}
  .checkin-cta:hover .cta-btn{filter:brightness(1.08);}
  .checkin-cta.done{border-color:rgba(61,220,132,.35);background:rgba(61,220,132,.08);}
  .checkin-cta.done .cta-ico{background:var(--good);}
  @media (max-width:520px){ .checkin-cta .cta-btn{display:none;} }
  .lb-cta{position:relative;overflow:hidden;border-radius:var(--radius);padding:22px 20px 20px;text-align:center;
    border:1px solid rgba(242,176,6,.4);background:radial-gradient(120% 90% at 50% 0%,rgba(242,176,6,.22),transparent 60%),
    linear-gradient(160deg,rgba(227,19,27,.25),rgba(11,12,14,.2));}
  .lb-cta .lb-cta-medals{display:flex;justify-content:center;gap:10px;margin-bottom:12px;}
  .lb-cta .lb-cta-medals span{width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;
    color:#0b0c0e;box-shadow:0 4px 14px rgba(0,0,0,.35);}
  .lb-cta .lb-cta-medals span svg{width:22px;height:22px;}
  .lb-cta .m-gold{background:linear-gradient(135deg,#ffd76a,#f2b006);transform:translateY(-6px) scale(1.12);}
  .lb-cta .m-silver{background:linear-gradient(135deg,#eef0f2,#aeb4ba);}
  .lb-cta .m-bronze{background:linear-gradient(135deg,#f0b27a,#b8692f);}
  .lb-cta .lb-cta-title{font-family:var(--font-display);font-weight:700;font-size:26px;line-height:1.15;}
  .lb-cta .lb-cta-sub{font-size:14px;color:var(--text-dim);margin:8px auto 0;max-width:420px;line-height:1.5;}
  .lb-cta ul{list-style:none;padding:0;margin:14px auto 0;max-width:360px;text-align:left;font-size:13.5px;}
  .lb-cta li{padding:5px 0 5px 26px;position:relative;}
  .lb-cta li:before{content:'\\26A1';position:absolute;left:2px;top:4px;}
  .lb-cta .lb-cta-btn{display:inline-block;margin-top:16px;padding:13px 26px;border:0;border-radius:100px;cursor:pointer;
    font:700 15px var(--font-ui, inherit);color:#0b0c0e;background:linear-gradient(135deg,var(--accent),var(--accent-2));
    box-shadow:0 6px 20px rgba(227,19,27,.35);}
  .lb-cta .lb-cta-btn:hover{filter:brightness(1.08);}
  .lb-cta .lb-cta-fine{font-size:12px;color:var(--text-dim);margin-top:10px;}
  .stat-box.lb-nudge{cursor:pointer;border-color:rgba(242,176,6,.4);}
`;

async function start() {
  document.head.insertAdjacentHTML('beforeend', `<style>${CTA_CSS}</style>`);
  const wrap = $('.wrap');
  wrap.style.visibility = 'hidden';
  me = await requireMember();

  // ----- chrome: header, tabs, Dojo off for the beta -----
  $('.pitch-tag').innerHTML = `<span class="dot"></span> Live beta &middot; ${esc(me.display_name)} &middot; <a href="join.html?edit=1" style="color:inherit">Edit profile</a> &middot; <a href="#" id="signout" style="color:inherit">Sign out</a>`;
  $('#signout').addEventListener('click', async (e) => {
    e.preventDefault(); (await supa()).auth.signOut(); location.href = 'join.html';
  });
  $('#btn-dojo').hidden = true;
  $('#view-dojo').hidden = true;
  const staff = me.role === 'trainer' || me.role === 'admin';
  if (!staff) { $('#btn-trainer').hidden = true; $('#view-trainer').innerHTML = ''; }
  const foot = $('.footer-note');
  if (foot) foot.innerHTML = 'Thunder Charge live beta for <b>Thunder Fitness</b> (Newark &middot; Livermore &middot; San Jose) &middot; <a href="privacy.html" style="color:inherit">Privacy</a> &middot; <a href="terms.html" style="color:inherit">Beta terms</a>';
  const want = new URLSearchParams(location.search).get('view');
  window.setView(want === 'trainer' && staff ? 'trainer' : 'member');
  if (!staff) $('#btn-member').parentElement.hidden = true; // a single tab is just noise

  try {
    await renderMember();
    if (staff) await renderTrainer();
  } catch (e) {
    wrap.insertAdjacentHTML('afterbegin', `<div class="callout" style="margin-top:20px">Something went wrong loading your data: ${esc(e.message)}</div>`);
  }
  wrap.style.visibility = '';
}

// =================================================================== member view

async function renderMember() {
  const s = await rpc('my_summary');
  const p = s.profile;
  const onBoard = p.approved;            // on the leaderboard (opt-in, trainer switches it on)
  const requested = p.leaderboard_requested;
  const lv = levelFor(s.points);
  const tier = tierFor(lv);
  const prog = levelProgress(s.points);

  $('#view-member .page-sub').textContent = onBoard
    ? 'Check in every visit to earn points, keep your streak alive and climb the board.'
    : 'Check in every visit to earn points, keep your streak alive and level up.';

  // Check-in banner: full width, right above the profile card, so it reads as
  // the main action of the page instead of a stray button in the header row.
  $('.synced-pill').hidden = true;
  $('#checkin-cta')?.remove();
  $('#view-member .grid').insertAdjacentHTML('beforebegin', s.checked_in_today
    ? `<div id="checkin-cta" class="checkin-cta done">
         <span class="cta-ico">&#10003;</span>
         <div class="cta-text"><div class="cta-title">Checked in today</div>
           <div class="cta-sub">${s.streak}-day streak. Come back tomorrow to keep it going.</div></div>
       </div>`
    : `<a id="checkin-cta" class="checkin-cta" href="checkin.html">
         <span class="cta-ico">&#9889;</span>
         <div class="cta-text"><div class="cta-title">Check in for today</div>
           <div class="cta-sub">At the gym? One tap checks you in. +10 pts${s.streak ? `, and keep your ${s.streak}-day streak alive` : ''}.</div></div>
         <span class="cta-btn">Check in</span>
       </a>`);

  // Profile card
  const profile = $('#view-member .profile-card');
  profile.innerHTML = `
    <div class="profile-top">
      <div class="avatar ${locClass(p.location_id)}">${avatarInner(p.display_name, p.avatar_url)}</div>
      <div>
        <div class="profile-name-row">
          <div class="profile-name">${esc(p.display_name)}</div>
          <div class="loc-pill ${locClass(p.location_id)}">${esc(LOCATIONS[p.location_id] || '')}</div>
        </div>
        <div class="profile-level">Level ${lv} &middot; <span class="tier-text tier-${tier.key}">${tier.name} Tier</span></div>
      </div>
    </div>
    <div class="profile-stats">
      <div class="stat-box"><div class="num">${fmt(s.points)}</div><div class="lbl">Total Points</div></div>
      <div class="stat-box"><div class="num">${s.streak}</div><div class="lbl">Day Streak</div></div>
      ${s.rank ? `<div class="stat-box"><div class="num">#${s.rank}</div><div class="lbl">Bay Area Rank</div></div>`
        : onBoard ? '<div class="stat-box"><div class="num">&mdash;</div><div class="lbl">Rank after 1st pts</div></div>'
        : `<a class="stat-box lb-nudge" href="#lb-join" style="text-decoration:none;color:inherit"><div class="num">&#127942;</div><div class="lbl">${requested ? 'Board requested' : 'Join the board'}</div></a>`}
    </div>
    <div class="xp-bar-row">
      <div class="xp-labels"><span>Level ${lv}</span><span>${prog.into} / ${prog.need} pts to Level ${lv + 1}</span></div>
      <div class="xp-track"><div class="xp-fill" style="width:${prog.pct}%"></div></div>
    </div>
    <div class="tier-key">
      ${[['rookie', 'Rookie', 'LV 1&ndash;4'], ['storm', 'Storm', 'LV 5&ndash;8'], ['elite', 'Elite', 'LV 9&ndash;13'], ['legend', 'Legend', 'LV 14+']]
        .map(([k, n, r]) => `<div class="tier-key-item${k === tier.key ? ' current' : ''}"><span class="tier-key-swatch tier-${k}"></span>${n} &middot; ${r}</div>`).join('')}
    </div>`;

  // Recent points
  setCard(card('view-member', "This Week's Points"), 'Recent Points', 'Live',
    s.recent.length ? s.recent.map((r) => `
      <div class="ledger-row">
        <div class="ledger-icon">${ICON.star}</div>
        <div class="ledger-main"><div class="ledger-title">${esc(r.note || r.kind)}</div><div class="ledger-sub">${timeAgo(r.created_at)}</div></div>
        <div class="ledger-pts">${r.points >= 0 ? '+' : ''}${r.points}</div>
      </div>`).join('')
      : '<p class="page-sub" style="margin:0">No points yet. Scan the check-in code on the gym TV to earn your first 10.</p>');

  // Trophy case, worked out from your own numbers
  const trophies = [
    ['Thunder Charge<br>Journey Started', true],
    ['First Check-in', s.checkins_total >= 1], ['10 Check-ins', s.checkins_total >= 10],
    ['25 Check-ins', s.checkins_total >= 25], ['50 Check-ins', s.checkins_total >= 50],
    ['100 Check-ins', s.checkins_total >= 100], ['7-Day Streak', s.streak >= 7],
    ['Storm Ready<br>hit Storm Tier', lv >= 5], ['Elite<br>hit Elite Tier', lv >= 9],
    ['Podium Finish', s.rank != null && s.rank <= 3],
  ];
  setCard(card('view-member', 'Trophy Case'), 'Trophy Case', `${trophies.filter((t) => t[1]).length} of ${trophies.length} earned`,
    `<div class="trophy-grid">${trophies.map(([l, ok]) => `<div class="trophy ${ok ? 'earned' : 'locked'}"><div class="trophy-medal"><div class="ico">${ICON.medal}</div></div><div class="trophy-lbl">${l}</div></div>`).join('')}</div>`);

  // Leaderboard: opt-in. Off until the member asks and a trainer switches it on.
  if (onBoard) {
    const [rows, locs] = await Promise.all([rpc('leaderboard', { p_limit: 10 }), rpc('location_standings', { p_period: 'all' })]);
    $('#lb-individual').innerHTML = rows.length ? rows.map((r) => lbRow(r)).join('') : '<p class="page-sub">No one has points on the board yet. Check in to be first.</p>';
    $('#lb-team').innerHTML = locs.map((l, i) => `
      <div class="lb-row${i < 3 ? ' rank' + (i + 1) : ''}"><div class="lb-rank">${i + 1}</div>
        <div class="lb-avatar ${locClass(l.location_id)}">${esc(l.name.slice(0, 3).toUpperCase())}</div>
        <div><div class="lb-name">${esc(l.name)}</div><div class="lb-streak">${l.members} member${l.members === 1 ? '' : 's'}</div></div>
        <div class="lb-pts">${fmt(l.points)}</div></div>`).join('');
    $('#lb-leave')?.remove();
    $('#lb-team').insertAdjacentHTML('afterend', `<p id="lb-leave" class="page-sub" style="margin:12px 0 0;font-size:12.5px">
      You're on the leaderboard${s.rank ? '' : '. You show up once you earn points'}. <a href="#" data-lb="leave" style="color:inherit">Leave the leaderboard</a></p>`);
  } else {
    const lb = $('#lb-individual').closest('.card');
    setCard(lb, 'Leaderboard', requested ? 'Requested' : 'Off', requested
      ? `<div class="callout" id="lb-join"><span>&#9203;</span><div><b>Request sent.</b> A trainer will add you to the leaderboard soon. Your points already count.</div></div>
         <div class="btn-row" style="margin-top:12px"><button class="btn btn-ghost" data-lb="leave">Cancel request</button></div>`
      : `<div class="lb-cta" id="lb-join">
         <div class="lb-cta-medals"><span class="m-silver">${ICON.medal}</span><span class="m-gold">${ICON.medal}</span><span class="m-bronze">${ICON.medal}</span></div>
         <div class="lb-cta-title">Up for a challenge?</div>
         <div class="lb-cta-sub">${s.points > 0 ? `Put your ${fmt(s.points)} points on the line and see` : 'Go head to head and see'} where you stand against members at Livermore, Newark and San Jose.</div>
         <ul>
           <li>Climb the Bay Area board with every check-in</li>
           <li>Chase the <b>Podium Finish</b> trophy for a top-3 spot</li>
           <li>Get your name on the gym TV if you opt in</li>
         </ul>
         <button class="lb-cta-btn" data-lb="join">I'm in, add me to the leaderboard</button>
         <div class="lb-cta-fine">Totally optional. A trainer adds you, and you can leave anytime.</div>
       </div>`);
  }
  const lbCard = $('#lb-individual')?.closest('.card') || card('view-member', 'Leaderboard');
  if (!lbCard.dataset.wired) {
    lbCard.dataset.wired = '1';
    lbCard.addEventListener('click', async (e) => {
      const act = e.target.closest('[data-lb]')?.dataset.lb; if (!act) return;
      e.preventDefault();
      if (act === 'leave' && e.target.tagName === 'A' && !confirmInline(e.target)) return;
      e.target.disabled = true;
      try { await rpc('set_my_leaderboard', { p_join: act === 'join' }); location.reload(); }
      catch (err) { e.target.disabled = false; console.error(err); }
    });
  }

  // Challenges
  const ch = s.challenges;
  setCard(card('view-member', 'Active Challenges'), 'Active Challenges', `${ch.length} running`,
    ch.length ? ch.map((c, i) => challengeHtml(c, i)).join('') : '<p class="page-sub" style="margin:0">No challenges running right now. Check back soon.</p>');
}

function lbRow(r) {
  const top = r.rank <= 3 ? ` rank${r.rank}` : '';
  return `<div class="lb-row${top}${r.is_me ? ' me' : ''}">
    <div class="lb-rank">${r.rank <= 3 ? `<span class="ico">${ICON.medal}</span>` : r.rank}</div>
    <div class="lb-avatar ${locClass(r.location_id)}">${avatarInner(r.display_name, r.avatar_url)}</div>
    <div><div class="lb-name">${esc(r.display_name)}${r.is_me ? ' (you)' : ''}</div>
      <div class="lb-streak">${r.streak}-day streak &middot; ${levelPill(r.points)}</div></div>
    <div class="lb-pts">${fmt(r.points)}</div></div>`;
}

function challengeHtml(c, i) {
  const pct = Math.min(100, Math.round((c.progress / c.target) * 100));
  const badge = c.audience === 'new_members' ? 'new members' : c.location_id ? LOCATIONS[c.location_id] : 'gym-wide';
  const unit = c.metric === 'checkins' ? 'check-ins' : 'done';
  return `<div class="challenge">
    <img class="challenge-bg${i % 2 ? ' mirror' : ''}" src="${PHOTOS[i % PHOTOS.length]}" alt="">
    <div class="challenge-scrim"></div>
    <div class="challenge-top">
      <div><div class="challenge-name">${esc(c.title)}</div><div class="challenge-desc">${esc(c.description || '')} Ends ${shortDate(c.ends_on)}.</div></div>
      <div class="challenge-badge">${esc(badge)}</div>
    </div>
    <div class="challenge-track"><div class="challenge-fill" style="width:${pct}%"></div></div>
    <div class="challenge-foot"><span>${pct >= 100 ? 'Complete!' : `${c.progress} of ${c.target} ${unit}`}</span><span>+${c.points} pts on completion</span></div>
  </div>`;
}

// =================================================================== trainer view

let roster = [];

async function renderTrainer() {
  $('#view-trainer .page-sub').textContent = 'Handle requests, build challenges, award points, and spot who needs a nudge.';
  roster = await rpc('roster');
  renderChallengeForm();
  renderApprovals();
  await renderRules();
  await renderEngagement();
  renderWatchlist();
  renderDirectory();
  renderDeskCode();
  if (me.role === 'admin') await renderGymSpots();
}

// Admin only: save where each gym is, for "I'm at the gym" check-in.
async function renderGymSpots() {
  const sb = await supa();
  const { data: locs } = await sb.from('locations').select('*').order('sort_order');
  const col = card('view-trainer', "Today's Check-in Code").parentElement;
  const el = document.createElement('div');
  card('view-trainer', "Today's Check-in Code").after(el);
  const draw = () => setCard(el, 'Gym Locations', 'For check-in by location', `
    <p class="page-sub" style="margin:0 0 10px;font-size:13px">Stand inside each gym and tap its button once. Members within about 150 m can then check in with one tap.</p>
    ${locs.map((l) => `<div class="roster-row"><div style="flex:1;"><div class="lb-name">${esc(l.name)}</div>
      <div class="lb-streak">${l.lat != null ? 'Location saved' : 'Not set yet'}</div></div>
      <button class="btn ${l.lat != null ? 'btn-ghost' : 'btn-primary'}" data-spot="${l.id}" style="padding:8px 14px">${l.lat != null ? 'Update to here' : "I'm here, save it"}</button></div>`).join('')}
    <div id="spot-msg" class="page-sub" style="margin:8px 0 0;font-size:13px"></div>`);
  draw();
  el.addEventListener('click', (e) => {
    const id = e.target.dataset?.spot; if (!id) return;
    const loc = locs.find((l) => l.id === id);
    if (!confirmInline(e.target)) return;
    $('#spot-msg').textContent = 'Getting your location...';
    navigator.geolocation.getCurrentPosition(async (pos) => {
      try {
        await rpc('set_location_coords', { p_location: id, p_lat: pos.coords.latitude, p_lng: pos.coords.longitude });
        loc.lat = pos.coords.latitude; loc.lng = pos.coords.longitude; draw();
        $('#spot-msg').textContent = `Saved ${loc.name} (accurate to about ${Math.round(pos.coords.accuracy)} m).`;
      } catch (err) { $('#spot-msg').textContent = err.message; }
    }, () => { $('#spot-msg').textContent = 'Allow location for this site in your browser, then try again.'; },
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  });
}

// Two-tap confirm so nobody saves the wrong gym by accident.
function confirmInline(btn) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; btn.textContent = 'Tap again to confirm';
  setTimeout(() => { delete btn.dataset.armed; }, 5000);
  return false;
}

// Today's check-in code, for when the TV isn't up yet or a member can't scan.
function renderDeskCode() {
  const col = card('view-trainer', 'Engagement, Last 8 Weeks')?.parentElement
    || card('view-trainer', 'Check-ins, Last 8 Weeks').parentElement;
  const el = document.createElement('div');
  col.prepend(el);
  setCard(el, "Today's Check-in Code", 'Changes every day', `
    <div class="form-grid"><div class="field" style="grid-column:1/-1;"><label>Location</label>
      <select id="code-loc">${Object.entries(LOCATIONS).map(([k, v]) => `<option value="${k}"${k === me.location_id ? ' selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div id="desk-code" style="font-family:var(--font-ui);font-weight:800;font-size:40px;letter-spacing:6px;color:var(--accent-2);text-align:center;margin-top:12px">&middot;&middot;&middot;</div>
    <p class="page-sub" style="margin:6px 0 0;text-align:center;font-size:12.5px">Members enter it at <b>Check in</b> in the app. The gym TV shows the same code as a QR.</p>`);
  const load = async () => { $('#desk-code').textContent = await rpc('get_checkin_code', { p_location: $('#code-loc').value }); };
  $('#code-loc').addEventListener('change', load);
  load();
}

function renderChallengeForm() {
  const el = card('view-trainer', 'Create a Challenge');
  const in30 = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  setCard(el, 'Create a Challenge', 'Counts check-ins automatically', `
    <form class="form-grid" id="ch-form">
      <div class="field" style="grid-column:1/-1;"><label>Challenge name</label><input name="title" required minlength="3" maxlength="80" placeholder="Winter Strength Kickoff"></div>
      <div class="field" style="grid-column:1/-1;"><label>Description</label><input name="description" maxlength="140" placeholder="Check in 12 times before New Year's"></div>
      <div class="field"><label>Applies to</label><select name="location_id"><option value="">Gym-wide (all locations)</option>${Object.entries(LOCATIONS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div>
      <div class="field"><label>Who</label><select name="audience"><option value="everyone">Everyone</option><option value="new_members">New members (joined in last 30 days)</option></select></div>
      <div class="field"><label>Check-ins needed</label><input name="target" type="number" min="1" max="200" value="12" required></div>
      <div class="field"><label>Points on completion</label><input name="points" type="number" min="0" max="2000" value="120" required></div>
      <div class="field"><label>Ends on</label><input name="ends_on" type="date" value="${in30}" required></div>
      <div class="btn-row" style="grid-column:1/-1;">
        <button class="btn btn-primary" type="submit" name="status" value="published">Publish Challenge</button>
        <button class="btn btn-ghost" type="submit" name="status" value="draft">Save as Draft</button>
      </div>
      <div id="ch-msg" style="grid-column:1/-1;"></div>
    </form>`);
  $('#ch-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const row = Object.fromEntries(f.entries());
    row.status = e.submitter.value;
    row.location_id = row.location_id || null;
    row.target = Number(row.target); row.points = Number(row.points);
    row.created_by = me.id;
    const sb = await supa();
    const { error } = await sb.from('challenges').insert(row);
    $('#ch-msg').innerHTML = error
      ? `<div class="callout">Couldn't save: ${esc(error.message)}</div>`
      : `<div class="callout"><span>&#9989;</span><div><b>${row.status === 'published' ? 'Published' : 'Saved as draft'}.</b> "${esc(row.title)}" ${row.status === 'published' ? 'is live for members now, and check-ins count toward it automatically.' : 'is saved but not visible to members yet.'}</div></div>`;
    if (!error) e.target.reset();
  });
}

function renderApprovals() {
  const el = card('view-trainer', 'Assign & Promote Belt');
  const trainerAsks = me.role === 'admin' ? roster.filter((m) => m.role === 'member' && m.requested_role === 'trainer') : [];
  const boardAsks = roster.filter((m) => m.leaderboard_requested && !m.approved && !trainerAsks.includes(m));
  const waiting = [...trainerAsks, ...boardAsks];
  const memberOpts = roster.map((m) => `<option value="${m.id}">${esc(m.display_name)} (${esc(LOCATIONS[m.location_id] || '')})</option>`).join('');
  setCard(el, 'Requests', `${waiting.length} waiting`, `
    <p class="page-sub" style="margin:0 0 10px">The leaderboard is opt-in. Members who ask to join show up here, and you can switch anyone on or off in the Member Directory.${me.role === 'admin' ? ' Trainer sign-ups also show up here for you to approve.' : ''}</p>
    <div id="pending">${waiting.length ? waiting.map((m) => {
      const t = trainerAsks.includes(m);
      return `
      <div class="roster-row"><div class="lb-avatar ${locClass(m.location_id)}">${avatarInner(m.display_name, m.avatar_url)}</div>
        <div style="flex:1;"><div class="lb-name">${esc(m.display_name)} <span class="flag hot">${t ? 'Trainer sign-up' : 'Wants leaderboard'}</span></div><div class="lb-streak">${esc(LOCATIONS[m.location_id] || '')} &middot; joined ${timeAgo(m.joined).toLowerCase()}</div></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
          ${t ? `<button class="btn btn-primary" data-make-trainer="${m.id}" style="padding:8px 14px">Approve as trainer</button>
                 <button class="btn btn-ghost" data-keep-member="${m.id}" style="padding:8px 14px">Keep as member</button>`
              : `<button class="btn btn-primary" data-board-on="${m.id}" style="padding:8px 14px">Add to board</button>
                 <button class="btn btn-ghost" data-board-off="${m.id}" style="padding:8px 14px">Not now</button>`}
        </div></div>`; }).join('')
      : '<p class="page-sub" style="margin:0">No requests right now.</p>'}</div>
    <div class="card-head" style="margin-top:18px"><h2>Award Points</h2></div>
    <form class="form-grid" id="award-form">
      <div class="field" style="grid-column:1/-1;"><label>Member</label><select name="member" required>${memberOpts}</select></div>
      <div class="field"><label>For</label><select name="kind" id="award-kind"></select></div>
      <div class="field"><label>Note (shows on TV shoutouts)</label><input name="note" maxlength="80" placeholder="Back squat 315"></div>
      <div class="btn-row" style="grid-column:1/-1;"><button class="btn btn-primary" type="submit">Award Points</button></div>
      <div id="award-msg" style="grid-column:1/-1;"></div>
    </form>`);
  el.addEventListener('click', async (e) => {
    const d = e.target.dataset || {};
    const id = d.makeTrainer || d.keepMember || d.boardOn || d.boardOff;
    if (!id) return;
    const m = roster.find((x) => x.id === id);
    e.target.disabled = true;
    try {
      if (d.makeTrainer || d.keepMember) {
        const role = d.makeTrainer ? 'trainer' : 'member';
        await rpc('set_role', { p_member: id, p_role: role });
        m.role = role; m.requested_role = 'member';
      }
      if (d.boardOn || d.boardOff) { await rpc('approve_member', { p_member: id, p_approved: !!d.boardOn }); m.approved = !!d.boardOn; m.leaderboard_requested = false; }
      e.target.closest('.roster-row').remove();
      if (!$('#pending .roster-row')) $('#pending').innerHTML = '<p class="page-sub" style="margin:0">No requests right now.</p>';
      renderDirectory();
    } catch (err) { e.target.disabled = false; alertBox(err); }
  });
  $('#award-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target).entries());
    try {
      await rpc('award_points', { p_member: f.member, p_kind: f.kind, p_points: null, p_note: f.note || null });
      const m = roster.find((x) => x.id === f.member);
      $('#award-msg').innerHTML = `<div class="callout"><span>&#9989;</span><div><b>Done.</b> Points awarded to ${esc(m?.display_name)}.</div></div>`;
      e.target.note.value = '';
    } catch (err) { $('#award-msg').innerHTML = `<div class="callout">${esc(err.message)}</div>`; }
  });
}

function alertBox(err) { console.error(err); }

async function renderRules() {
  const sb = await supa();
  const { data: rules } = await sb.from('point_rules').select('*').order('points');
  const el = card('view-trainer', 'Point Rules');
  setCard(el, 'Point Rules', 'Changes apply right away', `
    <table class="rule-table"><thead><tr><th>Earned for</th><th>Points</th><th>Live</th></tr></thead><tbody>
    ${rules.map((r) => `<tr><td>${esc(r.label)}</td>
      <td class="pts"><input type="number" min="0" max="1000" value="${r.points}" data-rule="${r.kind}" style="width:70px;background:transparent;border:1px solid var(--line);border-radius:6px;color:var(--accent-2);font:inherit;padding:4px 6px"></td>
      <td><div class="toggle${r.enabled ? ' on' : ''}" data-rule-toggle="${r.kind}"><div class="knob"></div></div></td></tr>`).join('')}
    </tbody></table>
    <p class="page-sub" style="margin:10px 0 0;font-size:12.5px">Check-ins and streak bonuses are automatic. The others are awarded by a trainer under Award Points. Automatic PushPress points come in Phase 2.</p>`);
  const kinds = rules.filter((r) => r.enabled && !['checkin', 'streak_bonus'].includes(r.kind));
  $('#award-kind').innerHTML = kinds.map((r) => `<option value="${r.kind}">${esc(r.label)} (+${r.points})</option>`).join('');
  el.addEventListener('change', async (e) => {
    const kind = e.target.dataset.rule; if (!kind) return;
    await sb.from('point_rules').update({ points: Number(e.target.value) }).eq('kind', kind);
  });
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-rule-toggle]'); if (!t) return;
    const on = !t.classList.contains('on');
    const { error } = await sb.from('point_rules').update({ enabled: on }).eq('kind', t.dataset.ruleToggle);
    if (!error) t.classList.toggle('on', on);
  });
}

async function renderEngagement() {
  const weeks = await rpc('weekly_checkins', { p_weeks: 8 });
  const max = Math.max(1, ...weeks.map((w) => w.checkins));
  const total = weeks.reduce((a, w) => a + w.checkins, 0);
  setCard(card('view-trainer', 'Engagement, Last 8 Weeks'), 'Check-ins, Last 8 Weeks', 'All locations', `
    <div class="engagement-bars">${weeks.map((w) => `<div class="bar" style="height:${Math.max(4, Math.round((w.checkins / max) * 100))}%" title="${w.checkins} check-ins"></div>`).join('')}</div>
    <div class="engagement-labels">${weeks.map((w) => `<span>${shortDate(w.week_start)}</span>`).join('')}</div>
    <div class="callout" style="margin-top:14px;"><span>&#128200;</span><div><b>${fmt(total)}</b> check-ins in the last 8 weeks, <b>${fmt(weeks.at(-1)?.checkins)}</b> so far this week.</div></div>`);
}

function daysSince(d) { return d ? Math.floor((Date.now() - new Date(d + 'T12:00:00')) / 864e5) : null; }

function renderWatchlist() {
  const rows = roster.filter((m) => m.role === 'member').map((m) => ({ ...m, gap: daysSince(m.last_checkin) }));
  const risk = rows.filter((m) => m.gap === null || m.gap >= 7).sort((a, b) => (b.gap ?? 999) - (a.gap ?? 999)).slice(0, 5);
  const hot = rows.filter((m) => m.streak >= 7).sort((a, b) => b.streak - a.streak).slice(0, 3);
  const row = (m, flag) => `<div class="roster-row"><div class="lb-avatar ${locClass(m.location_id)}">${avatarInner(m.display_name, m.avatar_url)}</div>
    <div style="flex:1;"><div class="lb-name">${esc(m.display_name)} ${levelPill(m.points)}</div>
    <div class="lb-streak">${flag === 'hot' ? `${m.streak}-day streak` : m.gap === null ? 'Has not checked in yet' : `No check-in in ${m.gap} days`}</div></div>
    <div class="flag ${flag}">${flag === 'hot' ? 'On fire' : 'At risk'}</div></div>`;
  setCard(card('view-trainer', 'Roster Watchlist'), 'Roster Watchlist', 'From check-in activity',
    (risk.map((m) => row(m, 'risk')).join('') + hot.map((m) => row(m, 'hot')).join(''))
      || '<p class="page-sub" style="margin:0">Nothing to flag yet.</p>');
}

function renderDirectory() {
  const el = card('view-trainer', 'Member Directory') || $('#member-directory');
  el.id = 'member-directory';
  const medals = ['gold', 'silver', 'bronze'];
  let place = 0;
  const onCount = roster.filter((m) => m.approved).length;
  setCard(el, 'Member Directory', `${roster.length} members &middot; ${onCount} on board`, `
    <p class="page-sub" style="margin:0 0 10px;font-size:12.5px">The switch puts a member on the leaderboard or takes them off.</p>` +
    (roster.slice().sort((a, b) => b.approved - a.approved || b.points - a.points).map((m) => {
      const medal = m.approved && m.points > 0 && place < 3 ? `<span class="award-medal ${medals[place++]}"><div class="ico">${ICON.medal}</div></span>` : '';
      const status = [m.role !== 'member' ? cap(m.role) : '', `${fmt(m.points)} pts`,
        m.approved ? 'On leaderboard' : m.leaderboard_requested ? 'Asked to join' : 'Leaderboard off'].filter(Boolean).join(' &middot; ');
      return `<div class="roster-row">${medal}<div class="lb-avatar ${locClass(m.location_id)}">${avatarInner(m.display_name, m.avatar_url)}</div>
        <div style="flex:1;"><div class="lb-name">${esc(m.display_name)} ${levelPill(m.points)}</div><div class="lb-streak">${esc(LOCATIONS[m.location_id] || '')} &middot; ${status}</div></div>
        <div class="toggle${m.approved ? ' on' : ''}" data-board-toggle="${m.id}" title="Leaderboard" role="switch" aria-checked="${!!m.approved}"><div class="knob"></div></div></div>`;
    }).join('') || '<p class="page-sub" style="margin:0">No members yet.</p>'));
  if (el.dataset.wired) return;
  el.dataset.wired = '1';
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-board-toggle]'); if (!t || t.dataset.busy) return;
    const m = roster.find((x) => x.id === t.dataset.boardToggle);
    const on = !m.approved;
    t.dataset.busy = '1';
    try {
      await rpc('approve_member', { p_member: m.id, p_approved: on });
      m.approved = on; m.leaderboard_requested = false;
      document.querySelector(`#pending [data-board-on="${m.id}"]`)?.closest('.roster-row')?.remove();
      renderDirectory();
    } catch (err) { delete t.dataset.busy; alertBox(err); }
  });
}

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

// Last, so every const above is initialized before start() runs.
if (isLive()) start();
