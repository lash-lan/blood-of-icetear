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
import { db, ensure, getSettings, json, parse } from './db.js';
import { CIRCLED, DETAIL, HELP_COST, describeLook, finalWords, fixLine, fixWords, lookOver, rangerNote, writePrompt } from './art-helpers.js';

const VENICE = 'https://api.venice.ai/api/v1';
const PAINT = 'seedream-v5-5';
const CHANGE = 'seedream-v5-5-edit';

// What Venice charges, in US dollars, from its price list in December 2026.
export const PRICES = { sizes: { '1K': 0.03, '2K': 0.06, '4K': 0.12 }, perPicture: 0.012 };
const SHAPES = ['16:9', '3:2', '4:3', '1:1', '3:4', '2:3', '9:16', '21:9'];
export const MAX_INPUTS = 6;
const MAX_WORDS = 7500;         // characters. Venice stops at 10,000, and the look and the characters are added.
const MAX_UPLOAD = 8_000_000;   // bytes. The page shrinks pictures well below this.
const MAX_REQUEST = 30_000_000; // Venice refuses a whole request over 32 MB.
export const MAX_AT_ONCE = 4;
const PIECE = 1_400_000;        // bytes, safely under the database's limit for one row
const PAINT_MS = 4 * 60 * 1000;
const STALE_MS = 6 * 60 * 1000;
const CHECK_STALE_MS = 4 * 60 * 1000;
const PAGE = 24;

// Added to a new scene when "Blood of Icetear look" is ticked.
export const LOOK = 'Painted as a grim dark fantasy oil painting, rich in fine detail, with visible brushwork and canvas texture. Every material looks different from the others: dull scratched steel, coarse matte wool, worn cracked leather, dry stone, real skin with pores. Muted charcoal, pewter and dark wine colours. Not glossy, not airbrushed, not a 3D render, no HDR, no bloom, no rim lighting, no lens flare, no glowing effects, no text, no signature.';

// Only when the words say nothing about the camera. The prompt writer always
// chooses one that suits the scene, and two different ones would fight.
const CAMERA = 'One hard light source, real weather, and a low, close camera.';
const lookFor = (words) => (/\b(camera|lens|\d{2,3} ?mm|close[- ]up|seen from)\b/i.test(words) ? LOOK : `${CAMERA} ${LOOK}`);

const bad = (msg, status = 400) => json({ error: msg }, status);

// The one thing this room will never paint: anything sexual with someone who
// is not an adult.
const YOUNG = /\b(child|children|childlike|kids?|minors|under-?aged?|pre-?teens?|teens?|teenaged?|teenagers?|school ?(girl|boy)s?|(little|young) (girl|boy)s?|toddlers?|infants?|bab(y|ies)|loli\w*|shota\w*|([1-9]|1[0-7]|(thir|four|fif|six|seven)teen)[- ]?(years?[- ]?old|yo|y\/o))\b/i;
const SEXUAL = /\b(nude|nudes|naked(?! (blades?|steel|swords?|edges?|flames?))|nudity|topless|undress\w*|unclothed|sex|sexy|sexual\w*|erotic\w*|porn\w*|nsfw|genitals?|nipples?|breasts?|penis|vagina|orgasm\w*|masturbat\w*|intercourse|rap(e|ed|ing)|lingerie|(without|no) cloth(es|ing))\b/i;
export const forbidden = (text) => YOUNG.test(text) && SEXUAL.test(text);
export const sexual = (text) => SEXUAL.test(text);

// ---- keeping pictures -------------------------------------------------------

async function keep(id, kind, bytes) {
  const d = db();
  await d.prepare('DELETE FROM st_art_data WHERE art_id = ?1 AND kind = ?2').bind(id, kind).run();
  for (let i = 0, seq = 0; i < bytes.length; i += PIECE, seq++) {
    await d.prepare('INSERT INTO st_art_data (art_id, kind, seq, data) VALUES (?1, ?2, ?3, ?4)').bind(id, kind, seq, bytes.slice(i, i + PIECE)).run();
  }
}

export async function fetchBytes(id, kind) {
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
  EXISTS (SELECT 1 FROM st_art_data t WHERE t.art_id = a.id AND t.kind = 'thumb') AS has_thumb,
  n.idea, n.people, n.changing, n.checking, n.report, n.checked`;
const TABLES = 'st_art a LEFT JOIN st_art_notes n ON n.art_id = a.id';
function tidy({ people, checking, report, checked, ...r }) {
  // A check that never came back.
  const lost = (checking === 'wanted' || checking === 'checking') && r.status === 'done' && Math.max(checked || 0, r.created) < Date.now() - CHECK_STALE_MS;
  return {
    ...r, look: !!r.look, has_thumb: !!r.has_thumb, inputs: parse(r.inputs, []),
    idea: r.idea || '', changing: !!r.changing, people: parse(people, []),
    check: { status: lost ? 'failed' : checking || '', problems: [], good: '', ...parse(report, {}), ...(lost ? { error: 'The checker never answered.' } : {}) },
  };
}

const dataUrl = (bytes) => `data:${pictureType(bytes)};base64,${toBase64(bytes)}`;

/** A picture for a model that can see: the full one, or the small copy if that is too heavy or not needed. */
async function seeable(id, small) {
  const bytes = (small && await fetchBytes(id, 'thumb')) || await fetchBytes(id, 'out');
  if (!bytes) return '';
  if (bytes.length > 8_000_000) { const less = await fetchBytes(id, 'thumb'); return less ? dataUrl(less) : ''; }
  return dataUrl(bytes);
}

/**
 * Which of the starting pictures are saved characters, [{ n, id, name, look }],
 * and whether picture 1 is being changed. It is not when it is a saved
 * character, who is then put in a new scene, unless the page says otherwise.
 */
async function whoIsWho(d, inputs, askedToChange) {
  const { results } = await d.prepare('SELECT id, name, look, art_id FROM st_art_people ORDER BY id').all();
  const people = inputs.map((id, i) => {
    const p = askedToChange && i === 0 ? null : results.find((r) => r.art_id === id);
    return p && { n: i + 1, id: p.id, name: p.name, look: p.look };
  }).filter(Boolean);
  return { people, changing: inputs.length > 0 && people[0]?.n !== 1 };
}
// "picture 3" in the words, with only two pictures attached.
const missingPicture = (text, n) => [...String(text).matchAll(/\bpictures? (\d{1,2})\b/gi)].map((m) => Number(m[1])).find((x) => x > n);

// A picture still marked as being painted after this long has failed somehow.
export async function dropStale(d) {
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

/**
 * Paint one picture and keep it. Called once by the background worker, never twice, so nothing is paid for twice.
 * given: the pictures to start from and who is in them, { pictures, people }, when they are not on the wall (photos.js).
 */
export async function paint(id, given) {
  await ensure();
  const d = db();
  const art = await d.prepare("SELECT * FROM st_art WHERE id = ?1 AND status = 'painting'").bind(id).first();
  if (!art) return;
  try {
    const key = env.VENICE_API_KEY;
    if (!key) throw new Error('The Venice key has not been added in Cloudflare yet.');
    const inputs = given?.pictures ?? parse(art.inputs, []);
    let path;
    let body;
    if (inputs.length) {
      const images = [];
      let total = 0;
      const circled = await fetchBytes(id, 'mark');
      for (const [i, from] of inputs.entries()) {
        const bytes = given ? from : (i === 0 && circled) || await fetchBytes(from, 'out');
        if (!bytes) throw new Error('One of the pictures you started from has been deleted.');
        const text = toBase64(bytes);
        total += text.length;
        if (total > MAX_REQUEST) throw new Error('Those pictures are too large together. Use fewer of them.');
        images.push(text);
      }
      path = '/image/multi-edit';
      const notes = await d.prepare('SELECT people, changing FROM st_art_notes WHERE art_id = ?1').bind(id).first();
      const words = circled ? `${art.prompt}\n${CIRCLED}` : notes?.changing ? art.prompt : `${art.prompt}${rangerNote(art.prompt, true)}`;
      const prompt = finalWords({ prompt: words, people: given?.people ?? parse(notes?.people, []), changing: !!notes?.changing, look: art.look ? lookFor(art.prompt) : '' });
      body = { modelId: CHANGE, prompt, images, resolution: art.size, aspect_ratio: art.shape, output_format: 'jpeg', safe_mode: false };
    } else {
      path = '/image/generate';
      body = {
        model: PAINT, prompt: `${art.prompt}${rangerNote(art.prompt, false)}${art.look ? `\n\n${lookFor(art.prompt)}` : ''}`, resolution: art.size, aspect_ratio: art.shape,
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
  await d.prepare("DELETE FROM st_art_data WHERE art_id = ?1 AND kind = 'mark'").bind(id).run();
}

export async function fail(id, why) {
  await db().prepare("UPDATE st_art SET status = 'failed', error = ?2 WHERE id = ?1 AND status = 'painting'").bind(id, String(why).slice(0, 400)).run();
}

// ---- looking a finished picture over ----------------------------------------

/** Compare a finished picture with what was asked for, if a check was wanted. */
export async function check(id) {
  await ensure();
  const d = db();
  const art = await d.prepare("SELECT a.prompt, a.inputs, n.* FROM st_art a JOIN st_art_notes n ON n.art_id = a.id WHERE a.id = ?1 AND a.status = 'done' AND n.checking IN ('wanted', 'checking')").bind(id).first();
  if (!art) return;
  await d.prepare("UPDATE st_art_notes SET checking = 'checking', checked = ?2 WHERE art_id = ?1").bind(id, Date.now()).run();
  let status = 'done';
  let report;
  try {
    const inputs = parse(art.inputs, []);
    const people = [];
    for (const p of parse(art.people, [])) {
      const url = await seeable(inputs[p.n - 1]);
      if (url) people.push({ ...p, url });
    }
    const before = art.changing && inputs.length ? await seeable(inputs[0]) : '';
    report = await lookOver({ result: await seeable(id), before, people, idea: art.idea, prompt: art.prompt }, await getSettings());
  } catch (e) {
    status = 'failed';
    const said = e?.message || String(e);
    const slow = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    report = { error: slow ? 'The checker took too long.' : /readable JSON|prohibited|safety|blocked|content/i.test(said) ? 'The checker would not look at this one. It turns some very gory or nude pictures away.' : `The checker could not look at this one: ${said.slice(0, 200)}` };
  }
  await d.prepare('UPDATE st_art_notes SET checking = ?2, report = ?3, checked = ?4 WHERE art_id = ?1').bind(id, status, JSON.stringify(report), Date.now()).run();
}

export const startWorker = async (id, only, photoId) => {
  const started = await env.STORYTELLER.get(env.STORYTELLER.idFromName(`art:${id}`)).fetch('https://storyteller/paint', { method: 'POST', body: JSON.stringify({ artId: id, only, photoId }) });
  if (!started.ok) throw new Error(`The painter did not start (${started.status}).`);
};

// ---- saved characters -------------------------------------------------------

async function allPeople(d) {
  const { results } = await d.prepare('SELECT id, name, look, art_id FROM st_art_people ORDER BY name').all();
  return Promise.all(results.map(async ({ art_id, ...p }) => ({ ...p, picture: await one(d, art_id) })));
}

async function savedCharacters(method, id, { request, d }) {
  if (method === 'POST' && !id) {
    const x = await request.json().catch(() => ({}));
    const name = String(x.name ?? '').replace(/\s+/g, ' ').trim();
    let look = String(x.look ?? '').trim().slice(0, 1200);
    if (!name) return bad('Give the character a name.');
    if (name.length > 60) return bad('That name is too long.');
    const art = await d.prepare("SELECT id FROM st_art WHERE id = ?1 AND status = 'done'").bind(Number(x.artId) || 0).first();
    if (!art) return bad('Choose a picture of the character first.');
    const who = Number(x.id) || 0;
    const same = await d.prepare('SELECT id FROM st_art_people WHERE lower(name) = lower(?1) AND id != ?2').bind(name, who).first();
    if (same) return bad(`You already have a character called ${name}.`);
    const other = await d.prepare('SELECT name FROM st_art_people WHERE art_id = ?1 AND id != ?2').bind(art.id, who).first();
    if (other) return bad(`That picture is already saved as ${other.name}. Choose another one.`);
    let row = who ? await d.prepare('UPDATE st_art_people SET name = ?2, look = ?3, art_id = ?4 WHERE id = ?1 RETURNING id').bind(who, name, look, art.id).first() : null;
    if (who && !row) return bad('No such character.', 404);
    row ??= await d.prepare('INSERT INTO st_art_people (name, look, art_id, created) VALUES (?1, ?2, ?3, ?4) RETURNING id').bind(name, look, art.id, Date.now()).first();
    // Left empty, the description is written from the picture.
    let wrote = false;
    let error = '';
    if (!look) {
      try {
        look = await describeLook(await seeable(art.id), name, await getSettings());
        await d.prepare('UPDATE st_art_people SET look = ?2 WHERE id = ?1').bind(row.id, look).run();
        wrote = true;
      } catch (e) { error = e?.message || String(e); }
    }
    return json({ person: { id: row.id, name, look, picture: await one(d, art.id) }, wrote, error });
  }
  if (method === 'DELETE' && id) {
    await d.prepare('DELETE FROM st_art_people WHERE id = ?1').bind(Number(id) || 0).run();
    return json({ ok: true });
  }
  return bad('Unknown request.', 404);
}

// ---- what the page asks for -------------------------------------------------

/** The pictures to start from, as a list of their numbers, or what is wrong with them. */
async function startingPictures(d, list) {
  const inputs = [...new Set((Array.isArray(list) ? list : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (inputs.length > MAX_INPUTS) return { error: `Use ${MAX_INPUTS} pictures at most.` };
  // What those pictures were painted from counts too, when deciding what is allowed.
  let words = '';
  for (const id of inputs) {
    const from = await d.prepare("SELECT a.prompt, a.kind, n.idea FROM st_art a LEFT JOIN st_art_notes n ON n.art_id = a.id WHERE a.id = ?1 AND a.status = 'done'").bind(id).first();
    if (!from) return { error: 'One of the pictures you started from has been deleted. Remove it and try again.' };
    if (from.kind === 'paint') words += `\n${from.prompt}\n${from.idea || ''}`;
  }
  return { inputs, words };
}
const ADULTS = 'This room only paints adults in anything sexual or nude. Change the words and try again.';

export async function artRoom(method, c, e, { request, url, d }) {
  if (c === 'people') return savedCharacters(method, e, { request, d });

  if (method === 'GET' && !c) {
    await dropStale(d);
    const before = Number(url.searchParams.get('before')) || Number.MAX_SAFE_INTEGER;
    const { results } = await d.prepare(`SELECT ${COLUMNS} FROM ${TABLES} WHERE a.id < ?1 AND a.status != 'saving'
      AND (a.status = 'done' OR NOT EXISTS (SELECT 1 FROM st_photos p WHERE p.art_id = a.id)) ORDER BY a.id DESC LIMIT ${PAGE + 1}`).bind(before).all();
    const sum = await d.prepare("SELECT COALESCE(SUM(cost), 0) AS spent, COALESCE(SUM(bytes), 0) AS bytes, COUNT(*) AS n FROM st_art WHERE status = 'done'").first();
    return json({ pictures: results.slice(0, PAGE).map(tidy), more: results.length > PAGE, ready: !!env.VENICE_API_KEY, prices: PRICES, maxInputs: MAX_INPUTS, look: LOOK, helpCost: HELP_COST, people: await allPeople(d), ...sum });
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

  // Turn a rough idea into a prompt. Nothing is painted and Venice is not asked.
  if (method === 'POST' && c === 'write') {
    const x = await request.json().catch(() => ({}));
    const idea = String(x.idea ?? '').trim();
    if (!idea) return bad('Type your idea first, in your own words.');
    if (idea.length > MAX_WORDS) return bad(`That is too long by ${(idea.length - MAX_WORDS).toLocaleString()} characters.`);
    const { error, inputs, words } = await startingPictures(d, x.inputs);
    if (error) return bad(error);
    const { people, changing } = await whoIsWho(d, inputs, !!x.changing);
    if (forbidden([idea, words, ...people.map((p) => p.look)].join('\n'))) return bad(ADULTS);
    const others = [];
    for (const [i, id] of inputs.entries()) if (!people.some((p) => p.n === i + 1)) others.push({ n: i + 1, url: await seeable(id, true) });
    const r = await writePrompt({ idea, people, others, changing, look: !changing && !!x.look, shape: SHAPES.includes(x.shape) ? x.shape : '16:9' }, await getSettings());
    if (r.refused) return bad(ADULTS);
    return json({ prompt: r.prompt.slice(0, MAX_WORDS) });
  }

  // Paint something.
  if (method === 'POST' && !c) {
    let x = await request.json().catch(() => ({}));
    if (!env.VENICE_API_KEY) return bad('The Venice key has not been added in Cloudflare yet.', 503);
    const { circled } = x;
    // Correcting a picture: the words come from the mistakes that were ticked.
    // With detail, it is the same picture again, only larger and finer.
    if (x.fixOf) {
      const old = await one(d, Number(x.fixOf) || 0);
      if (old?.status !== 'done') return bad('That picture is no longer there.', 404);
      const picks = old.check.problems.filter((p, i) => Array.isArray(x.picks) && x.picks.includes(i));
      const extra = String(x.extra ?? '').trim().slice(0, 1000);
      if (!x.detail && !picks.length && !extra) return bad(circled ? 'Say what should change inside the circle.' : 'Tick at least one mistake, or say what to fix.');
      // A character who came out wrong needs their own picture beside it.
      const refs = [];
      const fixes = [];
      for (const p of picks) {
        const face = p.likeness ? await d.prepare("SELECT s.art_id FROM st_art_people s JOIN st_art a ON a.id = s.art_id WHERE s.id = ?1 AND a.status = 'done'").bind(p.likeness).first() : null;
        if (face && face.art_id !== old.id && !refs.includes(face.art_id) && refs.length < MAX_INPUTS - 1) refs.push(face.art_id);
        fixes.push(fixLine(p, face && refs.includes(face.art_id) ? refs.indexOf(face.art_id) + 2 : 0));
      }
      if (extra) fixes.push(extra);
      // The numbers of the pictures change, so the first request uses names instead.
      const asked = old.kind === 'upload' ? '' : old.idea || old.people.reduce((t, p) => t.replace(new RegExp(`\\bpicture ${p.n}\\b`, 'gi'), `${p.name}'s picture`), old.prompt);
      x = x.detail ? { prompt: DETAIL, inputs: [old.id], changing: true, size: '4K', shape: 'auto', idea: asked, check: x.check }
        : { prompt: fixWords(fixes), inputs: [old.id, ...refs], changing: true, size: old.size, shape: 'auto', idea: asked, check: x.check };
    }
    const prompt = String(x.prompt ?? '').trim();
    const idea = String(x.idea ?? '').trim().slice(0, MAX_WORDS);
    if (!prompt) return bad('Say what to paint first.');
    if (prompt.length > MAX_WORDS) return bad(`That is too long by ${(prompt.length - MAX_WORDS).toLocaleString()} characters.`);
    const { error, inputs, words } = await startingPictures(d, x.inputs);
    if (error) return bad(error);
    const missing = missingPicture(prompt, inputs.length);
    if (missing) return bad(`Your words mention picture ${missing}, but ${inputs.length ? `only ${inputs.length} ${inputs.length === 1 ? 'is' : 'are'}` : 'no picture is'} attached. Add it, or take those words out.`);
    const { people, changing } = await whoIsWho(d, inputs, !!x.changing);
    const size = Object.hasOwn(PRICES.sizes, String(x.size)) ? x.size : '2K';
    const shape = SHAPES.includes(x.shape) ? x.shape : changing ? 'auto' : '16:9';
    if (forbidden([prompt, idea, words, ...people.map((p) => p.look)].join('\n'))) return bad(ADULTS);
    await dropStale(d);
    const busy = await d.prepare("SELECT COUNT(*) AS n FROM st_art WHERE status = 'painting'").first();
    if (busy.n >= MAX_AT_ONCE) return bad(`${MAX_AT_ONCE} pictures are already being painted. Wait for one to finish.`, 409);
    const row = await d.prepare(`INSERT INTO st_art (kind, status, prompt, look, shape, size, inputs, created) VALUES ('paint', 'painting', ?1, ?2, ?3, ?4, ?5, ?6) RETURNING id`)
      .bind(prompt, x.look && !changing ? 1 : 0, shape, size, JSON.stringify(inputs), Date.now()).first();
    try {
      await d.prepare('INSERT INTO st_art_notes (art_id, idea, people, changing, checking) VALUES (?1, ?2, ?3, ?4, ?5)')
        .bind(row.id, idea, JSON.stringify(people), changing ? 1 : 0, x.check ? 'wanted' : '').run();
      // The copy with the circle on it was sent just before, beside the picture itself.
      if (circled) await d.prepare("UPDATE st_art_data SET art_id = ?2 WHERE art_id = ?1 AND kind = 'mark'").bind(inputs[0], row.id).run();
      await startWorker(row.id);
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
  // Look a picture over, again or for the first time.
  if (method === 'POST' && e === 'check') {
    const now = await one(d, art.id);
    if (now.status !== 'done' || now.kind !== 'paint') return bad('Only finished paintings can be checked.');
    if (now.check.status !== 'wanted' && now.check.status !== 'checking') {
      await d.prepare(`INSERT INTO st_art_notes (art_id, checking, checked) VALUES (?1, 'wanted', ?2)
        ON CONFLICT (art_id) DO UPDATE SET checking = 'wanted', report = '{}', checked = ?2`).bind(art.id, Date.now()).run();
      await startWorker(art.id, 'check');
    }
    return json({ picture: await one(d, art.id) });
  }
  // A copy of the picture with a circle drawn around the spot to change.
  if (method === 'POST' && e === 'mark') {
    const file = (await request.formData()).get('file');
    if (!file || typeof file === 'string') return bad('The circle was not sent.');
    if (file.size > MAX_UPLOAD) return bad('That picture is too large to draw on.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (pictureType(bytes) !== 'image/jpeg') return bad('The copy with the circle has to be a JPEG.');
    await keep(art.id, 'mark', bytes);
    return json({ ok: true });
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
    const face = await d.prepare('SELECT name FROM st_art_people WHERE art_id = ?1').bind(art.id).first();
    if (face) return bad(`This is the saved picture of ${face.name}. Give ${face.name} another picture first, or remove them from your characters.`, 409);
    await remove(d, art.id);
    return json({ ok: true });
  }
  return bad('Unknown request.', 404);
}

const one = async (d, id) => {
  const row = await d.prepare(`SELECT ${COLUMNS} FROM ${TABLES} WHERE a.id = ?1`).bind(id).first();
  return row ? tidy(row) : null;
};

export const remove = (d, id) => d.batch([
  d.prepare('DELETE FROM st_photos WHERE art_id = ?1').bind(id),
  d.prepare('DELETE FROM st_art_data WHERE art_id = ?1').bind(id),
  d.prepare('DELETE FROM st_art_notes WHERE art_id = ?1').bind(id),
  d.prepare('DELETE FROM st_art WHERE id = ?1').bind(id),
]);
