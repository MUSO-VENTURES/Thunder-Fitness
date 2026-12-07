// Shared helpers for the live (Supabase-backed) version of Thunder Charge.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

const params = new URLSearchParams(location.search);

export function isLive() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY) && !params.has('demo');
}

let clientPromise = null;
export function supa() {
  if (!clientPromise) {
    clientPromise = import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/+esm')
      .then(({ createClient }) => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { flowType: 'implicit', persistSession: true, detectSessionInUrl: true },
      }));
  }
  return clientPromise;
}

export async function rpc(name, args) {
  const sb = await supa();
  const { data, error } = await sb.rpc(name, args || {});
  if (error) throw new Error(error.message);
  return data;
}

// Folder of the site root relative to the current page, for links and images.
export const ROOT = location.pathname.includes('/thundercharge/') ? '../' : './';

export async function currentProfile() {
  const sb = await supa();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  return data ? { ...data, email: session.user.email } : { id: session.user.id, email: session.user.email };
}

// Sends signed-out or half-onboarded visitors to the join page, then brings them back.
export async function requireMember() {
  const p = await currentProfile();
  if (!p || !p.accepted_terms_at) {
    const back = location.pathname.split('/').pop() + location.search;
    location.replace(`${ROOT}thundercharge/join.html?next=${encodeURIComponent(back)}`);
    return new Promise(() => {}); // page is navigating away
  }
  return p;
}

// ---------- display rules shared by the app and the TV board ----------

export const POINTS_PER_LEVEL = 250;
export function levelFor(points) { return 1 + Math.floor(Math.max(points, 0) / POINTS_PER_LEVEL); }
export function levelProgress(points) {
  const into = Math.max(points, 0) % POINTS_PER_LEVEL;
  return { into, need: POINTS_PER_LEVEL, pct: Math.round((into / POINTS_PER_LEVEL) * 100) };
}
export function tierFor(level) {
  if (level >= 14) return { key: 'legend', name: 'Legend' };
  if (level >= 9) return { key: 'elite', name: 'Elite' };
  if (level >= 5) return { key: 'storm', name: 'Storm' };
  return { key: 'rookie', name: 'Rookie' };
}

export const LOCATIONS = { livermore: 'Livermore', newark: 'Newark', sanjose: 'San Jose' };
export const BELTS = ['white', 'blue', 'purple', 'brown', 'black'];
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');

export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
export const fmt = (n) => Number(n || 0).toLocaleString('en-US');

export function initials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}
export function avatarInner(name, url) {
  return url ? `<img src="${esc(url)}" alt="${esc(name)}">` : esc(initials(name));
}

export function timeAgo(ts) {
  const d = (Date.now() - new Date(ts).getTime()) / 86400000;
  if (d < 1) return 'Today';
  if (d < 2) return 'Yesterday';
  return `${Math.floor(d)} days ago`;
}

export function shortDate(d) {
  return new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'numeric', day: 'numeric' });
}
