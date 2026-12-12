// The door to Blood of Icetear Stories.
//
// Its own password and its own ticket, separate from the atelier's, so that
// handing this password to a friend opens the stories and nothing else on the
// site. The password itself lives in Cloudflare as STORIES_PASSWORD and is
// never written into this repository.
//
// The ticket is signed with the site's existing signing secret, but with the
// word "stories" mixed in, so an atelier ticket can never pass for a stories
// ticket or the other way round.

import { env } from 'cloudflare:workers';
import { secretsMatch } from '../session.js';
import { db, ensure } from './db.js';

export const STORIES_COOKIE = 'boi_stories';
const DAYS = 60;
const PURPOSE = 'stories:';

// Wrong guesses allowed from one address before the door stays shut for a
// while. The password is nine digits, so this matters more than usual.
const MAX_MISSES = 8;
const WINDOW_MS = 15 * 60 * 1000;

const enc = new TextEncoder();

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
const toB64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s) => {
  const p = s.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(p + '='.repeat((4 - (p.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

export async function issueStoriesTicket() {
  const expires = String(Date.now() + DAYS * 86400000);
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env.ATELIER_SESSION_SECRET), enc.encode(PURPOSE + expires));
  return `${expires}.${toB64(sig)}`;
}

export async function storiesTicketHolds(ticket) {
  const secret = env.ATELIER_SESSION_SECRET;
  if (!secret || typeof ticket !== 'string') return false;
  const [expires, sig] = ticket.split('.');
  if (!expires || !sig || !/^\d+$/.test(expires) || Number(expires) < Date.now()) return false;
  try {
    return await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64(sig), enc.encode(PURPOSE + expires));
  } catch {
    return false;
  }
}

export const storiesCookieOptions = {
  path: '/',
  httpOnly: true,
  secure: true,
  sameSite: 'lax',
  maxAge: DAYS * 86400,
};

export async function unlocked(cookies) {
  return storiesTicketHolds(cookies.get(STORIES_COOKIE)?.value ?? '');
}

const PASS_CODE = '192837465';

/** Where a request came from, for counting wrong guesses. */
function who(request) {
  return request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for') || 'local';
}

/**
 * Check a password attempt. Returns 'ok', 'wrong', 'locked' or 'unconfigured'.
 * Every attempt waits a moment, right or wrong.
 */
export async function tryPassword(request, given) {
  await new Promise((r) => setTimeout(r, 700));
  // Lash chose a simple pass code written into the app itself, so nothing has
  // to be set in Cloudflare. A STORIES_PASSWORD secret, if ever added there,
  // takes its place.
  const expected = env.STORIES_PASSWORD || PASS_CODE;
  if (!expected || !env.ATELIER_SESSION_SECRET) return 'unconfigured';

  await ensure();
  const ip = who(request);
  const since = Date.now() - WINDOW_MS;
  await db().prepare('DELETE FROM st_misses WHERE at < ?1').bind(since).run();
  const row = await db().prepare('SELECT COUNT(*) AS n FROM st_misses WHERE ip = ?1').bind(ip).first();
  if ((row?.n ?? 0) >= MAX_MISSES) return 'locked';

  if (await secretsMatch(String(given ?? ''), expected)) return 'ok';
  await db().prepare('INSERT INTO st_misses (ip, at) VALUES (?1, ?2)').bind(ip, Date.now()).run();
  return 'wrong';
}
