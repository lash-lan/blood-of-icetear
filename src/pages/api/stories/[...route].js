// Every server call Blood of Icetear Stories makes comes through here.
//
// Nothing answers without the stories ticket, except the door itself.
// Players are told apart by a random device code their phone keeps, so each
// phone sees only its own adventures. There are no accounts.

import { db, ensure, json, parse, getSettings, saveSettings, loreKey, indexLore, logUsage } from '../../../lib/stories/db.js';
import { tryPassword, unlocked, issueStoriesTicket, STORIES_COOKIE, storiesCookieOptions } from '../../../lib/stories/auth.js';
import { readChunk, buildDossier, readImage, mergeEntries, loreBody, KINDS } from '../../../lib/stories/extract.js';
import { buildMessages, foldIfNeeded } from '../../../lib/stories/prompt.js';
import { askStream } from '../../../lib/stories/llm.js';
import { runawayGuard } from '../../../lib/stories/runaway.js';
import { RULE_DEFAULTS, RULE_KEYS } from '../../../lib/stories/rules.js';

import { env } from 'cloudflare:workers';

export const prerender = false;

const OWNER = /^[a-z0-9-]{8,64}$/;
const MAX_IMAGE = 1_400_000; // bytes, safely under the database's limit for one row
const s = (v, n) => String(v ?? '').trim().slice(0, n);

const bad = (msg, status = 400) => json({ error: msg }, status);

async function body(request) {
  try { return await request.json(); } catch { return {}; }
}

// ---- the router -------------------------------------------------------------

async function handle(method, { params, request, cookies, url, locals }) {
  const parts = String(params.route ?? '').split('/').filter(Boolean);
  const [a, b, c] = parts;

  if (method === 'POST' && a === 'login') {
    const { password } = await body(request);
    const result = await tryPassword(request, password);
    if (result === 'ok') {
      cookies.set(STORIES_COOKIE, await issueStoriesTicket(), storiesCookieOptions);
      return json({ ok: true });
    }
    return bad({
      wrong: 'That is not the password.',
      locked: 'Too many wrong guesses. Wait fifteen minutes and try again.',
      unconfigured: 'The password has not been set on the server yet.',
    }[result], result === 'locked' ? 429 : 401);
  }
  if (method === 'POST' && a === 'logout') {
    cookies.delete(STORIES_COOKIE, { path: '/' });
    return json({ ok: true });
  }

  if (!(await unlocked(cookies))) return bad('Locked.', 401);
  await ensure();
  const d = db();

  // ---- pictures ----
  if (method === 'GET' && a === 'image' && b) {
    const img = await d.prepare('SELECT mime, data FROM st_images WHERE id = ?1').bind(Number(b)).first();
    if (!img) return new Response('Not found', { status: 404 });
    return new Response(new Uint8Array(img.data), {
      headers: { 'content-type': img.mime, 'cache-control': 'private, max-age=604800, immutable' },
    });
  }

  // ---- what players see ----
  if (method === 'GET' && a === 'characters') {
    const { results } = await d.prepare('SELECT id, name, aliases, basics, backgrounds, roles, portrait_id FROM st_characters WHERE published = 1 ORDER BY name').all();
    return json({ characters: results.map(publicCharacter) });
  }

  if (a === 'adventures' && method === 'GET') {
    const owner = s(url.searchParams.get('owner'), 64);
    if (!OWNER.test(owner)) return bad('No device code.');
    const { results } = await d.prepare(`SELECT ss.id, ss.title, ss.updated, ss.character_id, p.sheet, c.name AS character_name, c.portrait_id,
        (SELECT COUNT(*) FROM st_messages m WHERE m.session_id = ss.id) AS lines
      FROM st_sessions ss JOIN st_players p ON p.id = ss.player_id LEFT JOIN st_characters c ON c.id = ss.character_id
      WHERE ss.owner = ?1 ORDER BY ss.updated DESC LIMIT 100`).bind(owner).all();
    return json({ adventures: results.map((r) => ({ ...r, sheet: parse(r.sheet, {}) })) });
  }

  if (a === 'adventure' && method === 'POST' && !b) {
    const x = await body(request);
    const owner = s(x.owner, 64);
    if (!OWNER.test(owner)) return bad('No device code.');
    const ch = await d.prepare('SELECT * FROM st_characters WHERE id = ?1').bind(Number(x.characterId)).first();
    if (!ch) return bad('No such character.');
    const bgs = parse(ch.backgrounds, []);
    const bg = bgs[Number(x.background)] ?? (x.customBackground ? { name: s(x.customBackground, 120), description: s(x.customBackground, 900) } : bgs[0] ?? {});
    const sh = x.sheet ?? {};
    const sheet = {
      name: s(sh.name, 60), race: s(sh.race, 60), gender: s(sh.gender, 40), age: s(sh.age, 40),
      hair: s(sh.hair, 120), eyes: s(sh.eyes, 120), physique: s(sh.physique, 300), skills: s(sh.skills, 600),
      role: s(sh.role, 80), roleDescription: s(sh.roleDescription, 300), extra: s(sh.extra, 800),
    };
    if (!sheet.name) return bad('Your character needs a name.');
    const now = Date.now();
    const p = await d.prepare('INSERT INTO st_players (owner, character_id, background, sheet, created) VALUES (?1, ?2, ?3, ?4, ?5) RETURNING id')
      .bind(owner, ch.id, JSON.stringify(bg), JSON.stringify(sheet), now).first();
    const sess = await d.prepare('INSERT INTO st_sessions (owner, player_id, character_id, title, created, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?5) RETURNING id')
      .bind(owner, p.id, ch.id, `${sheet.name} and ${ch.name}${bg.name ? `, ${bg.name}` : ''}`.slice(0, 160), now).first();
    return json({ sessionId: sess.id });
  }

  if (a === 'adventure' && b) {
    const owner = s(url.searchParams.get('owner'), 64);
    const sess = await d.prepare('SELECT * FROM st_sessions WHERE id = ?1 AND owner = ?2').bind(Number(b), owner).first();
    if (!sess) return bad('No such adventure.', 404);
    if (method === 'DELETE') {
      await d.batch([
        d.prepare('DELETE FROM st_messages WHERE session_id = ?1').bind(sess.id),
        d.prepare('DELETE FROM st_scenes WHERE session_id = ?1').bind(sess.id),
        d.prepare('DELETE FROM st_sessions WHERE id = ?1').bind(sess.id),
        d.prepare('DELETE FROM st_players WHERE id = ?1').bind(sess.player_id),
      ]);
      return json({ ok: true });
    }
    if (method === 'GET') {
      const player = await d.prepare('SELECT * FROM st_players WHERE id = ?1').bind(sess.player_id).first();
      const ch = await d.prepare('SELECT * FROM st_characters WHERE id = ?1').bind(sess.character_id).first();
      const { results: messages } = await d.prepare('SELECT id, role, content FROM st_messages WHERE session_id = ?1 ORDER BY id').bind(sess.id).all();
      return json({
        adventure: { id: sess.id, title: sess.title, summary: sess.summary },
        character: ch ? publicCharacter(ch) : null,
        sheet: parse(player?.sheet, {}),
        background: parse(player?.background, {}),
        messages,
      });
    }
  }

  if (method === 'POST' && a === 'undo') {
    const x = await body(request);
    const sess = await d.prepare('SELECT * FROM st_sessions WHERE id = ?1 AND owner = ?2').bind(Number(x.sessionId), s(x.owner, 64)).first();
    if (!sess) return bad('No such adventure.', 404);
    const { results: last } = await d.prepare('SELECT id, role FROM st_messages WHERE session_id = ?1 AND id > ?2 ORDER BY id DESC LIMIT 2').bind(sess.id, sess.summarized_upto).all();
    // Take back the last reply and the line that asked for it.
    const drop = last[0]?.role === 'assistant' ? last.filter((m, i) => i === 0 || m.role === 'user') : last.slice(0, 1);
    for (const m of drop) await d.prepare('DELETE FROM st_messages WHERE id = ?1').bind(m.id).run();
    // If the taken-back line had moved the scene, put the scene back as it was.
    for (const m of drop) if (m.role === 'user') await d.prepare('UPDATE st_scenes SET scene = prev_scene, upto = 0 WHERE session_id = ?1 AND upto = ?2').bind(sess.id, m.id).run();
    return json({ removed: drop.map((m) => m.id) });
  }

  if (method === 'POST' && a === 'chat') return chat(await body(request), locals);

  // ---- everything below is the admin side ----
  if (a !== 'admin') return bad('Unknown request.', 404);
  return admin(method, b, c, parts[3], { request, url, d });
}

function publicCharacter(r) {
  const basics = parse(r.basics, {});
  return {
    id: r.id, name: r.name, aliases: r.aliases, portraitId: r.portrait_id,
    title: basics.title || '', race: basics.race || '', era: basics.era || '',
    tagline: basics.tagline || '', backgrounds: parse(r.backgrounds, []), roles: parse(r.roles, []),
  };
}

// ---- the storyteller --------------------------------------------------------

// Drop out-of-character asides a model sometimes adds, such as a closing
// "(What will you do?)" or "[OOC: ...]" line.
// Sent in the stream when a runaway reply has been cut: the app shows only
// what comes after the last one of these.
const RESTART = '\u001e';
// Comes before a message for the player about something that went wrong. The
// app shows what follows it as a notice with a "Try again" button, not as story.
const NOTE = '\u001f';
// The very last thing sent, once the reply has been saved. If the app never
// gets it, the reply was cut off on the way (a dropped connection, or the
// server stopping the request).
const END = '\u0004';
const LOST = 'The storyteller lost its thread there.';
const HICCUP = 'The storyteller\'s server is having trouble and sent nothing back, even after three tries.';
const BROKE = 'The connection to the storyteller broke partway through.';
// How many times to ask the storyteller before giving up on a reply.
const TRIES = 3;
// A reply that breaks off after this many words is kept, ending at its last
// whole sentence. One that breaks off sooner is asked for again.
const KEEP_WORDS = 60;
// A reply that goes quiet this long partway through counts as broken off.
const SILENCE_MS = 30000;

/** The next piece of a stream, or an error if none comes within ms. */
function readWithin(reader, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The storyteller went quiet.')), ms); });
  return Promise.race([reader.read(), late]).finally(() => clearTimeout(timer));
}

function cleanReply(text) {
  const kept = stripNotes(text).split('\n').filter((line) => !/^\s*[([].*[)\]]\s*$/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return wholeSentences(kept);
}

// The interpreter's and checker's notes, and the rules reminder, ride along
// with the player's line. If the storyteller ever copies them back, cut them out.
function stripNotes(text) {
  return String(text).replace(/\[(HOW TO READ|CONTINUITY NOTES|THE SCENE RIGHT NOW|Storyteller rules for this reply)[\s\S]*?(\]|$)/g, '');
}

// If the reply was cut off by the length limit, end it at its last complete
// sentence instead of mid-word.
function wholeSentences(text) {
  if (/[.!?…]["”’')*]*$/.test(text)) return text;
  const m = text.match(/^[\s\S]*[.!?…]["”’')*]*(?=\s)/);
  return m && m[0].length > text.length * 0.5 ? m[0].trim() : text;
}

async function chat(x, locals) {
  const d = db();
  const owner = s(x.owner, 64);
  let session = await d.prepare('SELECT * FROM st_sessions WHERE id = ?1 AND owner = ?2').bind(Number(x.sessionId), owner).first();
  if (!session) return bad('No such adventure.', 404);
  const player = await d.prepare('SELECT * FROM st_players WHERE id = ?1').bind(session.player_id).first();
  const character = await d.prepare('SELECT * FROM st_characters WHERE id = ?1').bind(session.character_id).first();
  if (!player || !character) return bad('This adventure has lost its character.', 410);
  const settings = await getSettings();

  if (x.regenerate) {
    const last = await d.prepare('SELECT id, role FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 1').bind(session.id).first();
    if (last?.role === 'assistant') await d.prepare('DELETE FROM st_messages WHERE id = ?1').bind(last.id).run();
  }
  const text = s(x.text, 6000);
  if (text) {
    await d.prepare("INSERT INTO st_messages (session_id, role, content, created) VALUES (?1, 'user', ?2, ?3)").bind(session.id, text, Date.now()).run();
  }

  const count = await d.prepare('SELECT COUNT(*) AS n FROM st_messages WHERE session_id = ?1').bind(session.id).first();
  const begin = !text && (x.begin || count.n === 0);
  const { messages, notes, reading, scene } = await buildMessages({ session, character, player, settings, begin });
  if (import.meta.env.DEV && scene) console.log(`\n--- SCENE ---\n${scene}\n-------------`);
  // On the local preview only, show the interpreter's reading and the checker's notes in the server log.
  if (import.meta.env.DEV && reading) console.log(`\n--- INTERPRETER ---\n${reading}\n---------------------`);
  if (import.meta.env.DEV && notes) console.log(`\n--- CHECKER NOTES ---\n${notes}\n---------------------`);

  // The storyteller's server sometimes refuses or drops a reply partway, for
  // no reason on our side. Rather than show that, quietly ask again, up to
  // TRIES times in all.
  const open = async () => {
    let last;
    for (let i = 0; i < TRIES; i++) {
      if (i) await new Promise((r) => setTimeout(r, 700 * i));
      try { return await askStream(settings.rpModel, messages, { maxTokens: settings.replyTokens, temperature: settings.temperature }); } catch (e) { last = e; }
    }
    throw last;
  };
  let upstream;
  try {
    upstream = await open();
  } catch (e) {
    return bad(`The storyteller could not answer, even after ${TRIES} tries: ${e.message}`, 502);
  }

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const wordCount = (t) => t.split(/\s+/).filter(Boolean).length;

  const work = (async () => {
    let full = '';
    let usage = null;
    let stopped = false; // cut short by the runaway guard
    let note = '';
    let tries = 1;

    // Read one reply from the storyteller as it streams in, passing it on to
    // the app. Returns true if it arrived whole, false if it broke off.
    async function readOne(res) {
      const reader = res.body.getReader();
      const guard = runawayGuard();
      let buffer = '';
      let failed = false;
      try {
        while (!stopped) {
          const { value, done } = await readWithin(reader, SILENCE_MS);
          if (done) break;
          buffer += dec.decode(value, { stream: true });
          let nl;
          while ((nl = buffer.indexOf('\n')) >= 0) {
            const line = buffer.slice(0, nl).trim();
            buffer = buffer.slice(nl + 1);
            if (!line.startsWith('data:')) continue;
            const data = line.slice(5).trim();
            if (data === '[DONE]') continue;
            let parsed;
            try { parsed = JSON.parse(data); } catch { continue; /* a keep-alive or a partial line */ }
            if (parsed?.usage) usage = { ...parsed.usage, model: parsed.model };
            // The storyteller's server can give up partway and say so in the stream.
            if (parsed?.error || parsed?.choices?.[0]?.finish_reason === 'error') failed = true;
            const piece = parsed?.choices?.[0]?.delta?.content;
            if (!piece) continue;
            full += piece;
            const cut = guard(piece);
            if (cut !== null) {
              // The reply has started to loop. Cut it back to the last good
              // sentence, stop the storyteller, and tell the app to show
              // the cut version instead (everything after the marker).
              full = full.slice(0, cut).trim();
              const kept = wordCount(full) >= 8;
              if (!kept) full = '';
              await writer.write(enc.encode(RESTART + (kept ? full : NOTE + LOST))).catch(() => {});
              stopped = true;
              reader.cancel().catch(() => {});
              break;
            }
            await writer.write(enc.encode(piece)).catch(() => {});
          }
        }
      } catch {
        failed = true;
        reader.cancel().catch(() => {});
      }
      return !failed && (stopped || wordCount(full) > 0);
    }

    try {
      for (;;) {
        if (await readOne(upstream)) break;
        // It broke off. Keep what came if it is a proper reply already;
        // otherwise start again from nothing, while tries remain.
        if (wordCount(full) >= KEEP_WORDS) { note = BROKE; break; }
        if (tries >= TRIES) { full = ''; note = HICCUP; break; }
        tries++;
        full = '';
        await writer.write(enc.encode(RESTART)).catch(() => {});
        try { upstream = await open(); } catch { note = HICCUP; break; }
      }
      if (note) await writer.write(enc.encode((full ? '' : RESTART) + NOTE + note)).catch(() => {});
    } finally {
      await logUsage(usage?.model || settings.rpModel, 'Story replies', usage);
      try {
        const reply = cleanReply(full);
        if (reply) {
          await d.prepare("INSERT INTO st_messages (session_id, role, content, created) VALUES (?1, 'assistant', ?2, ?3)").bind(session.id, reply, Date.now()).run();
        }
        await d.prepare('UPDATE st_sessions SET updated = ?2 WHERE id = ?1').bind(session.id, Date.now()).run();
        await writer.write(enc.encode(END)).catch(() => {});
      } catch {
        // Without the end marker the app reloads the adventure, which shows
        // what was actually kept.
      }
      await writer.close().catch(() => {});
      // Once the adventure runs long, older lines are folded into the running
      // summary. That takes the storyteller half a minute, so it happens here,
      // after the reply has been delivered, and never holds a reply up.
      await foldIfNeeded(session, settings).catch(() => { /* it tries again after the next reply */ });
    }
  })();
  // Keep the server working until the summary is done, after the reply has gone.
  if (locals?.cfContext?.waitUntil) locals.cfContext.waitUntil(work);

  return new Response(readable, {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  });
}

// ---- admin ------------------------------------------------------------------

function cleanList(list, fields, max) {
  return (Array.isArray(list) ? list : []).slice(0, max).map((x) => {
    const o = {};
    for (const [k, n] of Object.entries(fields)) o[k] = s(x?.[k], n);
    return o;
  }).filter((o) => o.name);
}
const BG_FIELDS = { name: 120, era: 120, description: 900, opening: 500 };
const ROLE_FIELDS = { name: 80, description: 300 };
const BASIC_FIELDS = ['title', 'tagline', 'race', 'age', 'gender', 'era', 'home', 'appearance', 'personality', 'speech', 'role', 'background', 'notes'];

async function admin(method, b, c, e, { request, url, d }) {
  // characters
  if (b === 'characters' && method === 'GET') {
    const { results } = await d.prepare('SELECT * FROM st_characters ORDER BY name').all();
    const { results: imgs } = await d.prepare('SELECT id, character_id, kind, width, height, traits FROM st_images ORDER BY id').all();
    const { results: links } = await d.prepare('SELECT character_id, COUNT(*) AS n FROM st_links GROUP BY character_id').all();
    const linkCount = Object.fromEntries(links.map((l) => [l.character_id, l.n]));
    return json({
      characters: results.map((r) => ({
        ...r, basics: parse(r.basics, {}), backgrounds: parse(r.backgrounds, []), roles: parse(r.roles, []),
        images: imgs.filter((i) => i.character_id === r.id), linked: linkCount[r.id] ?? 0,
      })),
    });
  }

  if (b === 'character' && method === 'POST' && !c) {
    const x = await body(request);
    const name = s(x.name, 120);
    if (!name) return bad('A character needs a name.');
    const basics = {};
    for (const k of BASIC_FIELDS) basics[k] = s(x.basics?.[k], 4000);
    const now = Date.now();
    const vals = [name, s(x.aliases, 400), JSON.stringify(basics), JSON.stringify(cleanList(x.backgrounds, BG_FIELDS, 12)),
      JSON.stringify(cleanList(x.roles, ROLE_FIELDS, 20)), s(x.dossier, 40000), x.published === false ? 0 : 1, now];
    let row;
    if (x.id) {
      row = await d.prepare(`UPDATE st_characters SET name = ?1, aliases = ?2, basics = ?3, backgrounds = ?4, roles = ?5, dossier = ?6, published = ?7, updated = ?8
        WHERE id = ?9 RETURNING id`).bind(...vals, Number(x.id)).first();
    } else {
      row = await d.prepare(`INSERT INTO st_characters (name, aliases, basics, backgrounds, roles, dossier, published, updated, created)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8) RETURNING id`).bind(...vals).first();
    }
    return json({ id: row?.id });
  }

  if (b === 'character' && c && method === 'DELETE') {
    const id = Number(c);
    await d.batch([
      d.prepare('DELETE FROM st_images WHERE character_id = ?1').bind(id),
      d.prepare('DELETE FROM st_links WHERE character_id = ?1').bind(id),
      d.prepare('DELETE FROM st_messages WHERE session_id IN (SELECT id FROM st_sessions WHERE character_id = ?1)').bind(id),
      d.prepare('DELETE FROM st_scenes WHERE session_id IN (SELECT id FROM st_sessions WHERE character_id = ?1)').bind(id),
      d.prepare('DELETE FROM st_sessions WHERE character_id = ?1').bind(id),
      d.prepare('DELETE FROM st_players WHERE character_id = ?1').bind(id),
      d.prepare('DELETE FROM st_characters WHERE id = ?1').bind(id),
    ]);
    return json({ ok: true });
  }

  if (b === 'character' && c && e === 'dossier' && method === 'POST') {
    try { return json(await buildDossier(Number(c))); } catch (err) { return bad(err.message, 502); }
  }

  if (b === 'character' && c && e === 'links' && method === 'GET') {
    const { results } = await d.prepare(`SELECT l.id, l.kind, l.name, l.summary, k.note FROM st_links k JOIN st_lore l ON l.id = k.lore_id
      WHERE k.character_id = ?1 ORDER BY k.note = '', l.kind, l.name`).bind(Number(c)).all();
    return json({ links: results });
  }

  // images
  if (b === 'image' && method === 'POST' && !c) {
    const form = await request.formData();
    const file = form.get('file');
    const characterId = Number(form.get('characterId'));
    if (!file || typeof file === 'string') return bad('No picture was sent.');
    if (file.size > MAX_IMAGE) return bad('That picture is too large. It should be shrunk before upload.');
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return bad('Only JPEG, PNG or WebP pictures.');
    const kind = form.get('kind') === 'portrait' ? 'portrait' : 'reference';
    const data = new Uint8Array(await file.arrayBuffer());
    const row = await d.prepare('INSERT INTO st_images (character_id, kind, mime, data, width, height, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7) RETURNING id')
      .bind(characterId, kind, file.type, data, Number(form.get('width')) || null, Number(form.get('height')) || null, Date.now()).first();
    const ch = await d.prepare('SELECT portrait_id FROM st_characters WHERE id = ?1').bind(characterId).first();
    if (kind === 'portrait' || !ch?.portrait_id) await d.prepare('UPDATE st_characters SET portrait_id = ?2 WHERE id = ?1').bind(characterId, row.id).run();
    return json({ id: row.id });
  }
  if (b === 'image' && c && e === 'read' && method === 'POST') {
    try { return json(await readImage(Number(c))); } catch (err) { return bad(err.message, 502); }
  }
  if (b === 'image' && c && e === 'portrait' && method === 'POST') {
    const img = await d.prepare('SELECT character_id FROM st_images WHERE id = ?1').bind(Number(c)).first();
    if (!img) return bad('No such picture.', 404);
    await d.batch([
      d.prepare("UPDATE st_images SET kind = 'reference' WHERE character_id = ?1").bind(img.character_id),
      d.prepare("UPDATE st_images SET kind = 'portrait' WHERE id = ?1").bind(Number(c)),
      d.prepare('UPDATE st_characters SET portrait_id = ?2 WHERE id = ?1').bind(img.character_id, Number(c)),
    ]);
    return json({ ok: true });
  }
  if (b === 'image' && c && method === 'POST' && e === 'traits') {
    const x = await body(request);
    await d.prepare('UPDATE st_images SET traits = ?2 WHERE id = ?1').bind(Number(c), s(x.traits, 2500)).run();
    return json({ ok: true });
  }
  if (b === 'image' && c && method === 'DELETE') {
    await d.batch([
      d.prepare('UPDATE st_characters SET portrait_id = NULL WHERE portrait_id = ?1').bind(Number(c)),
      d.prepare('DELETE FROM st_images WHERE id = ?1').bind(Number(c)),
    ]);
    return json({ ok: true });
  }

  // documents
  if (b === 'docs' && method === 'GET') {
    const { results } = await d.prepare(`SELECT dd.*, (SELECT COUNT(*) FROM st_chunks c WHERE c.doc_id = dd.id AND c.done = 1) AS done,
        (SELECT COUNT(*) FROM st_chunks c WHERE c.doc_id = dd.id AND c.done = 0 AND c.error != '') AS failed
      FROM st_docs dd ORDER BY dd.id DESC`).all();
    return json({ docs: results });
  }
  if (b === 'doc' && method === 'POST' && !c) {
    const x = await body(request);
    const title = s(x.title, 200) || 'Untitled';
    const row = await d.prepare('INSERT INTO st_docs (title, chars, chunks, created) VALUES (?1, 0, 0, ?2) RETURNING id').bind(title, Date.now()).first();
    return json({ id: row.id });
  }
  if (b === 'doc' && c && e === 'chunks' && method === 'POST') {
    const x = await body(request);
    const docId = Number(c);
    const list = (Array.isArray(x.chunks) ? x.chunks : []).map((t) => String(t)).filter((t) => t.trim()).slice(0, 60);
    const start = Number(x.start) || 0;
    let chars = 0;
    for (let i = 0; i < list.length; i++) {
      const text = list[i].slice(0, 20000);
      chars += text.length;
      const row = await d.prepare('INSERT INTO st_chunks (doc_id, seq, text) VALUES (?1, ?2, ?3) RETURNING id').bind(docId, start + i, text).first();
      await d.prepare('INSERT INTO st_chunks_fts (rowid, text) VALUES (?1, ?2)').bind(row.id, text).run();
    }
    await d.prepare('UPDATE st_docs SET chars = chars + ?2, chunks = chunks + ?3 WHERE id = ?1').bind(docId, chars, list.length).run();
    return json({ added: list.length });
  }
  if (b === 'doc' && c && e === 'pending' && method === 'GET') {
    const { results } = await d.prepare('SELECT id FROM st_chunks WHERE doc_id = ?1 AND done = 0 ORDER BY seq').bind(Number(c)).all();
    return json({ pending: results.map((r) => r.id) });
  }
  if (b === 'doc' && c && method === 'DELETE') {
    const id = Number(c);
    await d.batch([
      d.prepare('DELETE FROM st_chunks_fts WHERE rowid IN (SELECT id FROM st_chunks WHERE doc_id = ?1)').bind(id),
      d.prepare('DELETE FROM st_chunks WHERE doc_id = ?1').bind(id),
      d.prepare('DELETE FROM st_docs WHERE id = ?1').bind(id),
    ]);
    return json({ ok: true });
  }
  if (b === 'chunk' && c && e === 'read' && method === 'POST') {
    try { return json(await readChunk(Number(c))); } catch (err) { return bad(err.message, 502); }
  }

  // lore
  if (b === 'lore' && method === 'GET' && !c) {
    const q = s(url.searchParams.get('q'), 200);
    const kind = s(url.searchParams.get('kind'), 20);
    const offset = Math.max(0, Number(url.searchParams.get('offset')) || 0);
    let rows;
    if (q) {
      const term = q.replace(/["*]/g, ' ').trim().split(/\s+/).map((w) => `"${w}"*`).join(' ');
      ({ results: rows } = await d.prepare(`SELECT l.* FROM st_lore_fts f JOIN st_lore l ON l.id = f.rowid WHERE st_lore_fts MATCH ?1
        ${kind ? 'AND l.kind = ?2' : ''} ORDER BY rank LIMIT 60 OFFSET ${offset}`).bind(...(kind ? [term, kind] : [term])).all().catch(() => ({ results: [] })));
    } else {
      ({ results: rows } = await d.prepare(`SELECT * FROM st_lore ${kind ? 'WHERE kind = ?1' : ''} ORDER BY name LIMIT 60 OFFSET ${offset}`)
        .bind(...(kind ? [kind] : [])).all());
    }
    const counts = await d.prepare('SELECT kind, COUNT(*) AS n FROM st_lore GROUP BY kind').all();
    return json({ lore: rows.map((r) => ({ ...r, related: parse(r.related, []) })), counts: counts.results });
  }
  if (b === 'lore' && method === 'POST' && !c) {
    const x = await body(request);
    const kind = KINDS.includes(x.kind) ? x.kind : 'concept';
    const name = s(x.name, 160);
    if (!name) return bad('A lore entry needs a name.');
    const related = Array.isArray(x.related) ? x.related.map((r) => s(r, 120)).filter(Boolean) : String(x.related ?? '').split(',').map((r) => r.trim()).filter(Boolean);
    const vals = [kind, name, loreKey(kind, name), s(x.summary, 600), s(x.details, 8000), s(x.era, 120), JSON.stringify(related), Date.now()];
    let row;
    try {
      row = x.id
        ? await d.prepare('UPDATE st_lore SET kind = ?1, name = ?2, key = ?3, summary = ?4, details = ?5, era = ?6, related = ?7, updated = ?8, locked = 1 WHERE id = ?9 RETURNING *').bind(...vals, Number(x.id)).first()
        : await d.prepare("INSERT INTO st_lore (kind, name, key, summary, details, era, related, updated, locked, sources) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 1, '[]') RETURNING *").bind(...vals).first();
    } catch {
      return bad('Another entry of that kind already has that name.');
    }
    await indexLore(row.id, row.name, loreBody(row));
    return json({ id: row.id });
  }
  if (b === 'lore' && c && method === 'DELETE') {
    await d.batch([
      d.prepare('DELETE FROM st_lore_fts WHERE rowid = ?1').bind(Number(c)),
      d.prepare('DELETE FROM st_links WHERE lore_id = ?1').bind(Number(c)),
      d.prepare('DELETE FROM st_lore WHERE id = ?1').bind(Number(c)),
    ]);
    return json({ ok: true });
  }

  // bulk import, for character files and lore prepared outside the app
  if (b === 'import' && method === 'POST') {
    const x = await body(request);
    let characters = 0;
    const charIds = [];
    for (const ch of Array.isArray(x.characters) ? x.characters : []) {
      const name = s(ch.name, 120);
      if (!name) continue;
      const basics = {};
      for (const k of BASIC_FIELDS) basics[k] = s(ch.basics?.[k] ?? ch[k], 4000);
      const vals = [name, s(ch.aliases, 400), JSON.stringify(basics), JSON.stringify(cleanList(ch.backgrounds, BG_FIELDS, 12)),
        JSON.stringify(cleanList(ch.roles, ROLE_FIELDS, 20)), s(ch.dossier, 40000), Date.now()];
      const old = await d.prepare('SELECT id FROM st_characters WHERE name = ?1').bind(name).first();
      if (old) {
        await d.prepare('UPDATE st_characters SET aliases = ?2, basics = ?3, backgrounds = ?4, roles = ?5, dossier = ?6, updated = ?7 WHERE id = ?8')
          .bind(...vals.slice(0, 1), ...vals.slice(1), old.id).run();
        charIds.push(old.id);
      } else {
        const row = await d.prepare('INSERT INTO st_characters (name, aliases, basics, backgrounds, roles, dossier, updated, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7) RETURNING id').bind(...vals).first();
        charIds.push(row.id);
      }
      characters++;
    }
    const entries = Array.isArray(x.lore) ? x.lore : [];
    // An imported entry is the final word: if one of that name exists, it is
    // replaced outright rather than merged. New names go in the normal way.
    const fresh = [];
    let lore = 0;
    for (const e of entries) {
      const kind = KINDS.includes(String(e?.kind).toLowerCase()) ? String(e.kind).toLowerCase() : 'concept';
      const name = s(e?.name, 160);
      if (!name) continue;
      const old = await d.prepare('SELECT id FROM st_lore WHERE key = ?1').bind(loreKey(kind, name)).first();
      if (!old) { fresh.push(e); continue; }
      const aliases = (Array.isArray(e.aliases) ? e.aliases : []).map((a) => s(a, 120)).filter(Boolean);
      const related = (Array.isArray(e.related) ? e.related : []).map((a) => s(a, 120)).filter(Boolean);
      const details = (aliases.length ? `Also called: ${aliases.join(', ')}.\n` : '') + s(e.details, 8000);
      const row = await d.prepare('UPDATE st_lore SET name = ?2, summary = ?3, details = ?4, era = ?5, related = ?6, updated = ?7 WHERE id = ?1 RETURNING *')
        .bind(old.id, name, s(e.summary, 600), details, s(e.era, 120), JSON.stringify(related), Date.now()).first();
      await indexLore(row.id, row.name, loreBody(row));
      lore++;
    }
    lore += await mergeEntries(fresh, null);
    // Imported lore is cemented by default: later document reading adds new
    // entries around it but never rewrites it.
    if (x.lock !== false) {
      for (const e of entries) {
        const kind = KINDS.includes(String(e?.kind).toLowerCase()) ? String(e.kind).toLowerCase() : 'concept';
        if (e?.name) await d.prepare('UPDATE st_lore SET locked = 1 WHERE key = ?1').bind(loreKey(kind, s(e.name, 160))).run();
      }
    }
    // Lore that arrives together with a character belongs to that character.
    for (const id of charIds) {
      for (const e of entries) {
        const kind = KINDS.includes(String(e?.kind).toLowerCase()) ? String(e.kind).toLowerCase() : 'concept';
        const row = e?.name && await d.prepare('SELECT id FROM st_lore WHERE key = ?1').bind(loreKey(kind, s(e.name, 160))).first();
        if (row) await d.prepare("INSERT OR IGNORE INTO st_links (character_id, lore_id, note) VALUES (?1, ?2, '')").bind(id, row.id).run();
      }
    }
    return json({ characters, lore });
  }

  // settings
  if (b === 'settings') {
    if (method === 'GET') return json({ settings: await getSettings(), ruleDefaults: RULE_DEFAULTS });
    if (method === 'POST') {
      const x = await body(request);
      const patch = {};
      for (const k of ['rpModel', 'extractModel', 'visionModel']) if (x[k]) patch[k] = s(x[k], 120);
      for (const [k, lo, hi] of [['temperature', 0, 2], ['replyTokens', 100, 4000], ['replyWords', 40, 1000], ['loreEntries', 0, 40], ['loreExcerpts', 0, 10], ['checker', 0, 1], ['interpreter', 0, 1]]) {
        if (x[k] !== undefined && x[k] !== '') patch[k] = Math.min(hi, Math.max(lo, Number(x[k]) || 0));
      }
      // The written rules. A box left empty or matching the original is
      // stored as empty, meaning "use the original", so later improvements to
      // the original still reach it.
      for (const k of RULE_KEYS) {
        if (typeof x[k] !== 'string') continue;
        const v = x[k].replace(/\r\n/g, '\n').trim();
        patch[k] = !v || v === RULE_DEFAULTS[k].trim() ? '' : v.slice(0, 30000);
      }
      return json({ settings: await saveSettings(patch) });
    }
  }

  // what has been spent, from OpenRouter itself and from the app's own ledger
  if (b === 'usage' && method === 'GET') {
    const now = Date.now();
    const day = now - 86400000;
    const week = now - 7 * 86400000;
    const month = now - 30 * 86400000;
    const { results: byModel } = await d.prepare(`SELECT model, purpose, COUNT(*) AS calls,
        SUM(tokens_in) AS tokens_in, SUM(tokens_out) AS tokens_out,
        SUM(CASE WHEN at >= ?1 THEN cost ELSE 0 END) AS day,
        SUM(CASE WHEN at >= ?2 THEN cost ELSE 0 END) AS week,
        SUM(CASE WHEN at >= ?3 THEN cost ELSE 0 END) AS month,
        SUM(cost) AS total
      FROM st_usage GROUP BY model, purpose ORDER BY total DESC`).bind(day, week, month).all();
    const { results: recent } = await d.prepare('SELECT at, model, purpose, tokens_in, tokens_out, cost FROM st_usage ORDER BY id DESC LIMIT 30').all();
    const since = await d.prepare('SELECT MIN(at) AS at FROM st_usage').first();
    return json({
      openrouter: await openRouterAccount(),
      models: await getSettings(),
      byModel, recent, ledgerSince: since?.at ?? null,
    });
  }

  if (b === 'stats' && method === 'GET') {
    const one = async (sql) => (await d.prepare(sql).first())?.n ?? 0;
    return json({
      characters: await one('SELECT COUNT(*) AS n FROM st_characters'),
      docs: await one('SELECT COUNT(*) AS n FROM st_docs'),
      chunks: await one('SELECT COUNT(*) AS n FROM st_chunks'),
      chunksDone: await one('SELECT COUNT(*) AS n FROM st_chunks WHERE done = 1'),
      lore: await one('SELECT COUNT(*) AS n FROM st_lore'),
      adventures: await one('SELECT COUNT(*) AS n FROM st_sessions'),
    });
  }

  return bad('Unknown request.', 404);
}

// The live key's own spending and the account balance, straight from
// OpenRouter. Covers everything the key is used for, not only this app.
async function openRouterAccount() {
  const key = env.OPENROUTER_API_KEY;
  if (!key) return { error: 'No OpenRouter key is set on the server.' };
  const get = async (path) => {
    const r = await fetch(`https://openrouter.ai/api/v1/${path}`, { headers: { authorization: `Bearer ${key}` } });
    if (!r.ok) return null;
    return (await r.json().catch(() => null))?.data ?? null;
  };
  const [k, c] = await Promise.all([get('key'), get('credits')]);
  return {
    key: k ? { today: k.usage_daily, week: k.usage_weekly, month: k.usage_monthly, total: k.usage, limit: k.limit, remaining: k.limit_remaining } : null,
    credits: c ? { bought: c.total_credits, used: c.total_usage, left: c.total_credits - c.total_usage } : null,
  };
}

// ---- Astro entry points -----------------------------------------------------

const wrap = (method) => async (ctx) => {
  try {
    return await handle(method, ctx);
  } catch (e) {
    return bad(e?.message || 'Something went wrong.', 500);
  }
};

export const GET = wrap('GET');
export const POST = wrap('POST');
export const DELETE = wrap('DELETE');
