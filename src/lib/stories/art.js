// The art room: painting new pictures and changing existing ones with
// Seedream 5.5 on Venice, the picture model Lash chose after testing.
//
// The Venice key lives in Cloudflare as VENICE_API_KEY and is never written
// into this repository.
//
// Painting takes up to a minute, so it is done by the same kind of background
// worker as the story replies (storyteller.js). The page only asks now and
// then whether a picture is finished, so it carries on if the phone switches
// apps. Pictures are kept in the stories database, cut into pieces because one
// row there cannot hold a large picture.

import { env } from 'cloudflare:workers';
import { db, ensure, json, parse } from './db.js';

const VENICE = 'https://api.venice.ai/api/v1';
const PAINT = 'seedream-v5-5';
const CHANGE = 'seedream-v5-5-edit';

// What Venice charges, in US dollars, from its price list in December 2026.
export const PRICES = { sizes: { '1K': 0.03, '2K': 0.06, '4K': 0.12 }, perPicture: 0.012 };
const SHAPES = ['16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16', '21:9'];
export const MAX_INPUTS = 6;
const MAX_WORDS = 8000;         // characters. Venice stops at 10,000.
const MAX_UPLOAD = 8_000_000;   // bytes. The page shrinks pictures well below this.
const MAX_REQUEST = 30_000_000; // Venice refuses a whole request over 32 MB.
const MAX_AT_ONCE = 4;
const PIECE = 1_400_000;        // bytes, safely under the database's limit for one row
const PAINT_MS = 4 * 60 * 1000;
const STALE_MS = 6 * 60 * 1000;
const PAGE = 24;

// Added to a new picture when "Blood of Icetear look" is ticked.
export const LOOK = 'Painted as a grim dark fantasy oil painting with visible brushwork and canvas texture. Materials differ from each other: dull scratched steel, matte wool, worn cracked leather, dry stone, real skin with pores. One hard light source, real weather, a low close camera, and something at stake. Muted charcoal, pewter and dark wine colours. Not glossy, not airbrushed, not a 3D render, no HDR, no bloom, no rim lighting, no lens flare, no glowing effects, no text, no signature.';

const bad = (msg, status = 400) => json({ error: msg }, status);

// The one thing this room will never paint: anything sexual with someone who
// is not an adult.
const YOUNG = /\b(child|children|childlike|kids?|minors|under-?aged?|pre-?teens?|teens?|teenaged?|teenagers?|school ?(girl|boy)s?|(little|young) (girl|boy)s?|toddlers?|infants?|bab(y|ies)|loli\w*|shota\w*|([1-9]|1[0-7]|(thir|four|fif|six|seven)teen)[- ]?(years?[- ]?old|yo|y\/o))\b/i;
const SEXUAL = /\b(nude|nudes|naked(?! (blades?|steel|swords?|edges?|flames?))|nudity|topless|undress\w*|unclothed|sex|sexy|sexual\w*|erotic\w*|porn\w*|nsfw|genitals?|nipples?|breasts?|penis|vagina|orgasm\w*|masturbat\w*|intercourse|rap(e|ed|ing)|lingerie|(without|no) cloth(es|ing))\b/i;
export const forbidden = (text) => YOUNG.test(text) && SEXUAL.test(text);

// ---- keeping pictures -------------------------------------------------------

async function keep(id, kind, bytes) {
  const d = db();
  await d.prepare('DELETE FROM st_art_data WHERE art_id = ?1 AND kind = ?2').bind(id, kind).run();
  for (let i = 0, seq = 0; i < bytes.length; i += PIECE, seq++) {
    await d.prepare('INSERT INTO st_art_data (art_id, kind, seq, data) VALUES (?1, ?2, ?3, ?4)').bind(id, kind, seq, bytes.slice(i, i + PIECE)).run();
  }
}

async function fetchBytes(id, kind) {
  const d = db();
  const { results: seqs } = await d.prepare('SELECT seq FROM st_art_data WHERE art_id = ?1 AND kind = ?2 ORDER BY seq').bind(id, kind).all();
  const pieces = [];
  // One piece at a time: a single answer from the database has a size limit too.
  for (const { seq } of seqs) {
    const row = await d.prepare('SELECT data FROM st_art_data WHERE art_id = ?1 AND kind = ?2 AND seq = ?3').bind(id, kind, seq).first();
    if (row) pieces.push(new Uint8Array(row.data));
  }
  if (!pieces.length) return null;
  const all = new Uint8Array(pieces.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of pieces) { all.set(p, at); at += p.length; }
  return all;
}

function toBase64(bytes) {
  const parts = [];
  // In steps of three bytes' multiples, so the pieces join up exactly.
  for (let i = 0; i < bytes.length; i += 24576) parts.push(btoa(String.fromCharCode(...bytes.subarray(i, i + 24576))));
  return parts.join('');
}

/** What kind of picture these bytes are, from their first few, or '' if none. */
function pictureType(b) {
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45) return 'image/webp';
  return '';
}

const COLUMNS = `a.id, a.kind, a.status, a.prompt, a.look, a.shape, a.size, a.inputs, a.error, a.mime, a.width, a.height, a.bytes, a.cost, a.created,
  EXISTS (SELECT 1 FROM st_art_data t WHERE t.art_id = a.id AND t.kind = 'thumb') AS has_thumb`;
const tidy = (r) => ({ ...r, look: !!r.look, has_thumb: !!r.has_thumb, inputs: parse(r.inputs, []) });

// A picture still marked as being painted after this long has failed somehow.
async function dropStale(d) {
  await d.prepare("UPDATE st_art SET status = 'failed', error = 'This one never came back from Venice. Try it again.' WHERE status = 'painting' AND created < ?1")
    .bind(Date.now() - STALE_MS).run();
}

// ---- painting, inside the background worker ---------------------------------

/** Turn Venice's answer into plain words when it did not paint. */
async function whyNot(res) {
  const data = await res.json().catch(() => null);
  const said = typeof data?.error === 'string' ? data.error : data?.error?.message || '';
  const refunded = data?.credits_refunded ?? data?.error?.credits_refunded;
  if (res.status === 401 || res.status === 403) return 'Venice did not accept the key. Check VENICE_API_KEY in Cloudflare.';
  if (res.status === 402) return 'Not enough Venice credit. Add some at venice.ai/settings/api, then try again.';
  if (res.status === 422 || /content polic/i.test(said)) {
    return `Seedream refused this one because of its content rules.${refunded === true ? ' Venice refunded it.' : refunded === false ? ' Venice still charged for it.' : ''} Try different words, or a different picture.`;
  }
  if (res.status === 413) return 'Those pictures are too large together. Use fewer of them.';
  if (res.status === 429 || res.status === 503) return 'Seedream is busy right now. Wait a minute and try again.';
  return `Venice could not paint this one (${res.status})${said ? `: ${said.slice(0, 200)}` : '.'}`;
}

/** Paint one picture and keep it. Called once by the background worker, never twice, so nothing is paid for twice. */
export async function paint(id) {
  await ensure();
  const d = db();
  const art = await d.prepare("SELECT * FROM st_art WHERE id = ?1 AND status = 'painting'").bind(id).first();
  if (!art) return;
  try {
    const key = env.VENICE_API_KEY;
    if (!key) throw new Error('The Venice key has not been added in Cloudflare yet.');
    const inputs = parse(art.inputs, []);
    let path;
    let body;
    if (inputs.length) {
      const images = [];
      let total = 0;
      for (const from of inputs) {
        const bytes = await fetchBytes(from, 'out');
        if (!bytes) throw new Error('One of the pictures you started from has been deleted.');
        const text = toBase64(bytes);
        total += text.length;
        if (total > MAX_REQUEST) throw new Error('Those pictures are too large together. Use fewer of them.');
        images.push(text);
      }
      path = '/image/multi-edit';
      body = { modelId: CHANGE, prompt: art.prompt, images, resolution: art.size, aspect_ratio: art.shape, output_format: 'jpeg', safe_mode: false };
    } else {
      path = '/image/generate';
      body = {
        model: PAINT, prompt: art.look ? `${art.prompt}\n\n${LOOK}` : art.prompt, resolution: art.size, aspect_ratio: art.shape,
        format: 'jpeg', return_binary: true, safe_mode: false, hide_watermark: true,
      };
    }
    const res = await fetch(VENICE + path, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PAINT_MS),
    });
    if (!res.ok) throw new Error(await whyNot(res));
    const bytes = new Uint8Array(await res.arrayBuffer());
    const mime = pictureType(bytes);
    if (!mime) throw new Error('Venice answered, but not with a picture. Try again.');
    await keep(id, 'out', bytes);
    const cost = PRICES.sizes[art.size] + PRICES.perPicture * inputs.length;
    await d.prepare("UPDATE st_art SET status = 'done', mime = ?2, bytes = ?3, cost = ?4 WHERE id = ?1").bind(id, mime, bytes.length, cost).run();
  } catch (e) {
    const slow = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    await fail(id, slow ? 'Seedream took too long and was stopped. Try again.' : e?.message || String(e));
  }
}

export async function fail(id, why) {
  await db().prepare("UPDATE st_art SET status = 'failed', error = ?2 WHERE id = ?1 AND status = 'painting'").bind(id, String(why).slice(0, 400)).run();
}

// ---- what the page asks for -------------------------------------------------

export async function artRoom(method, c, e, { request, url, d }) {
  if (method === 'GET' && !c) {
    await dropStale(d);
    const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
    const { results } = await d.prepare(`SELECT ${COLUMNS} FROM st_art a WHERE a.id < ?1 AND a.status != 'saving' ORDER BY a.id DESC LIMIT ${PAGE + 1}`).bind(before).all();
    const sum = await d.prepare("SELECT COALESCE(SUM(cost), 0) AS spent, COALESCE(SUM(bytes), 0) AS bytes, COUNT(*) AS n FROM st_art WHERE status = 'done'").first();
    return json({ pictures: results.slice(0, PAGE).map(tidy), more: results.length > PAGE, ready: !!env.VENICE_API_KEY, prices: PRICES, maxInputs: MAX_INPUTS, look: LOOK, ...sum });
  }

  // How much Venice credit is left. Asking is free.
  if (method === 'GET' && c === 'credit') {
    if (!env.VENICE_API_KEY) return json({ left: null });
    const r = await fetch(`${VENICE}/api_keys/rate_limits`, { headers: { authorization: `Bearer ${env.VENICE_API_KEY}` }, signal: AbortSignal.timeout(15000) }).catch(() => null);
    if (r?.status === 401) return json({ left: null, error: 'Venice did not accept the key. Check VENICE_API_KEY in Cloudflare.' });
    const left = r?.ok ? (await r.json().catch(() => null))?.data?.balances?.USD : null;
    return json({ left: Number.isFinite(left) ? left : null });
  }

  // A picture from the phone or computer, to change or to use as a reference.
  if (method === 'POST' && c === 'upload') {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string') return bad('No picture was sent.');
    if (file.size > MAX_UPLOAD) return bad('That picture is too large.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mime = pictureType(bytes);
    if (!mime) return bad('Only JPEG, PNG or WebP pictures.');
    const row = await d.prepare(`INSERT INTO st_art (kind, status, prompt, mime, width, height, bytes, created) VALUES ('upload', 'saving', ?1, ?2, ?3, ?4, ?5, ?6) RETURNING id`)
      .bind(String(file.name || '').slice(0, 120), mime, Number(form.get('width')) || null, Number(form.get('height')) || null, bytes.length, Date.now()).first();
    try {
      await keep(row.id, 'out', bytes);
      await d.prepare("UPDATE st_art SET status = 'done' WHERE id = ?1").bind(row.id).run();
    } catch (err) {
      await remove(d, row.id);
      throw err;
    }
    return json({ picture: await one(d, row.id) });
  }

  // Paint something.
  if (method === 'POST' && !c) {
    const x = await request.json().catch(() => ({}));
    if (!env.VENICE_API_KEY) return bad('The Venice key has not been added in Cloudflare yet.', 503);
    const prompt = String(x.prompt ?? '').trim();
    if (!prompt) return bad('Say what to paint first.');
    if (prompt.length > MAX_WORDS) return bad(`That is too long by ${(prompt.length - MAX_WORDS).toLocaleString()} characters.`);
    const inputs = [...new Set((Array.isArray(x.inputs) ? x.inputs : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (inputs.length > MAX_INPUTS) return bad(`Use ${MAX_INPUTS} pictures at most.`);
    const size = Object.hasOwn(PRICES.sizes, String(x.size)) ? x.size : '2K';
    const shape = SHAPES.includes(x.shape) ? x.shape : inputs.length ? 'auto' : '16:9';
    let words = prompt;
    for (const id of inputs) {
      const from = await d.prepare("SELECT prompt, kind FROM st_art WHERE id = ?1 AND status = 'done'").bind(id).first();
      if (!from) return bad('One of the pictures you started from has been deleted. Remove it and try again.');
      if (from.kind === 'paint') words += `\n${from.prompt}`;
    }
    if (forbidden(words)) return bad('This room only paints adults in anything sexual or nude. Change the words and try again.');
    await dropStale(d);
    const busy = await d.prepare("SELECT COUNT(*) AS n FROM st_art WHERE status = 'painting'").first();
    if (busy.n >= MAX_AT_ONCE) return bad(`${MAX_AT_ONCE} pictures are already being painted. Wait for one to finish.`, 409);
    const row = await d.prepare(`INSERT INTO st_art (kind, status, prompt, look, shape, size, inputs, created) VALUES ('paint', 'painting', ?1, ?2, ?3, ?4, ?5, ?6) RETURNING id`)
      .bind(prompt, x.look && !inputs.length ? 1 : 0, shape, size, JSON.stringify(inputs), Date.now()).first();
    try {
      const started = await env.STORYTELLER.get(env.STORYTELLER.idFromName(`art:${row.id}`)).fetch('https://storyteller/paint', { method: 'POST', body: JSON.stringify({ artId: row.id }) });
      if (!started.ok) throw new Error(`The painter did not start (${started.status}).`);
    } catch (err) {
      await fail(row.id, err?.message || err);
    }
    return json({ picture: await one(d, row.id) });
  }

  const art = /^\d+$/.test(c || '') ? await d.prepare('SELECT id, mime, status, created FROM st_art WHERE id = ?1').bind(Number(c)).first() : null;
  if (!art) return bad('No such picture.', 404);

  if (method === 'GET' && !e) {
    if (art.status === 'painting') await dropStale(d);
    return json({ picture: await one(d, art.id) });
  }
  if (method === 'GET' && (e === 'picture' || e === 'thumb')) {
    const bytes = await fetchBytes(art.id, e === 'thumb' ? 'thumb' : 'out');
    if (!bytes) return new Response('Not found', { status: 404 });
    const mime = e === 'thumb' ? 'image/jpeg' : art.mime;
    const headers = { 'content-type': mime, 'cache-control': 'private, max-age=604800, immutable', 'x-content-type-options': 'nosniff' };
    if (url.searchParams.get('save')) headers['content-disposition'] = `attachment; filename="icetear-art-${art.id}.${mime.split('/')[1].replace('jpeg', 'jpg')}"`;
    return new Response(bytes, { headers });
  }
  // The page makes a small copy of each picture, so the wall opens quickly on a phone.
  if (method === 'POST' && e === 'thumb') {
    const form = await request.formData();
    const file = form.get('file');
    if (!file || typeof file === 'string' || file.size > 400_000) return bad('No small copy was sent.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (pictureType(bytes) !== 'image/jpeg') return bad('The small copy has to be a JPEG.');
    await keep(art.id, 'thumb', bytes);
    await d.prepare('UPDATE st_art SET width = ?2, height = ?3 WHERE id = ?1').bind(art.id, Number(form.get('width')) || null, Number(form.get('height')) || null).run();
    return json({ ok: true });
  }
  if (method === 'DELETE' && !e) {
    if (art.status === 'painting' && Date.now() - art.created < STALE_MS) return bad('This one is still being painted. Wait for it to finish first.', 409);
    await remove(d, art.id);
    return json({ ok: true });
  }
  return bad('Unknown request.', 404);
}

const one = async (d, id) => tidy(await d.prepare(`SELECT ${COLUMNS} FROM st_art a WHERE a.id = ?1`).bind(id).first());

const remove = (d, id) => d.batch([
  d.prepare('DELETE FROM st_art_data WHERE art_id = ?1').bind(id),
  d.prepare('DELETE FROM st_art WHERE id = ?1').bind(id),
]);
