// Pictures asked for in the middle of an adventure: "[photo of Hannarial]".
//
// The page spots the request (photo-ask.js) and sends it here instead of to the
// storyteller. A background worker then works out who is meant, gathers how
// they look and what is happening to them, has a prompt written, and paints it
// with the art room's painter (art.js). The page asks now and then whether it
// is finished, so it carries on if the phone switches apps.
//
// Where a face comes from, the first of these that exists:
//   1. the character saved in the art room under that name
//   2. their portrait on the Characters tab
//   3. the first picture painted of them that is still in this adventure, so
//      someone the storyteller made up keeps the same face from then on
//   4. words only: the lore, the player's sheet, or what the story said

import { env } from 'cloudflare:workers';
import { db, getSettings, json, parse } from './db.js';
import { MAX_AT_ONCE, dropStale, fail, fetchBytes, forbidden, remove, sexual, startWorker } from './art.js';
import { knownLook, writePhoto } from './art-helpers.js';
import { askJSON } from './llm.js';
import { loreBody } from './extract.js';
import { knownScene, storyPart } from './checker.js';
import { namesIn } from './events.js';
import { callName, findPeople, wordsOf } from './photo-ask.js';

const MAX_ASK = 400;
const MAX_PEOPLE = 3;
const MAX_REFERENCE = 8_000_000; // bytes. Larger ones are swapped for their small copy.
const SIZE = '2K';

const bad = (msg, status = 400) => json({ error: msg }, status);
const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---- who there is to ask for ------------------------------------------------

/** Everyone with a name: the player, the main characters, the lore's people and the art room's saved characters. */
async function everyone(d, sheet) {
  const [chars, lore, saved] = await Promise.all([
    d.prepare('SELECT id, name, aliases, portrait_id FROM st_characters ORDER BY id').all(),
    d.prepare("SELECT id, name FROM st_lore WHERE kind = 'person' ORDER BY id").all(),
    d.prepare('SELECT name, look, art_id FROM st_art_people ORDER BY id').all(),
  ]);
  const list = chars.results.map((c) => ({ name: c.name, aliases: c.aliases, character: c }));
  for (const l of lore.results) {
    const words = wordsOf(l.name);
    const same = list.find((p) => callName(p.name) === callName(l.name) && (words.every((w) => wordsOf(p.name).includes(w)) || wordsOf(p.name).every((w) => words.includes(w))));
    if (same) same.lore = l; else list.push({ name: l.name, aliases: '', lore: l });
  }
  for (const s of saved.results) {
    const same = list.find((p) => wordsOf(p.name).join(' ') === wordsOf(s.name).join(' ')) || list.find((p) => callName(p.name) && callName(p.name) === callName(s.name));
    if (same && !same.saved) same.saved = s; else list.push({ name: s.name, aliases: '', saved: s });
  }
  return sheet?.name ? [{ name: sheet.name, aliases: '', sheet }, ...list] : list;
}

/** Their names only, for the page, so that "[Hannarial]" by itself is understood. */
export const namesFor = async (d, sheet) => (await everyone(d, sheet)).map(({ name, aliases }) => ({ name, aliases }));

// ---- what the page is told --------------------------------------------------

const COLUMNS = 'p.id, p.ask, p.name, p.after_id, p.line, a.status, a.error, a.shape';
const tidy = (r) => r && { id: r.id, ask: r.ask, name: r.name, afterId: r.after_id, withLine: !!r.line, status: r.status, error: r.error, shape: r.shape };

/** The pictures asked for in one adventure, oldest first. */
export async function photosOf(d, sessionId) {
  const { results } = await d.prepare(`SELECT ${COLUMNS} FROM st_photos p JOIN st_art a ON a.id = p.art_id WHERE p.session_id = ?1 ORDER BY p.id`).bind(sessionId).all();
  return results.map(tidy);
}

/** Forget an adventure's pictures. The finished ones stay in the art room. */
export async function forgetPhotos(d, where, value) {
  const { results } = await d.prepare(`SELECT art_id FROM st_photos WHERE ${where}`).bind(value).all();
  for (const { art_id: id } of results) await dropUnfinished(d, id);
  await d.prepare(`DELETE FROM st_photos WHERE ${where}`).bind(value).run();
}
async function dropUnfinished(d, artId) {
  const art = await d.prepare('SELECT status FROM st_art WHERE id = ?1').bind(artId).first();
  if (art?.status === 'failed') await remove(d, artId);
}

/** The adventure was deleted while this was being painted, and nothing came of it: leave nothing behind. */
export async function dropOrphan(photoId, artId) {
  const d = db();
  const photo = await d.prepare('SELECT id FROM st_photos WHERE id = ?1').bind(photoId).first();
  const art = photo ? null : await d.prepare('SELECT status FROM st_art WHERE id = ?1').bind(artId).first();
  if (art && art.status !== 'done') await remove(d, artId);
}

async function newArt(d) {
  if (!env.VENICE_API_KEY) return { error: bad('The Venice key has not been added in Cloudflare yet, so no picture can be painted.', 503) };
  await dropStale(d);
  const busy = await d.prepare("SELECT COUNT(*) AS n FROM st_art WHERE status = 'painting'").first();
  if (busy.n >= MAX_AT_ONCE) return { error: bad(`${MAX_AT_ONCE} pictures are already being painted. Wait for one to finish, then ask again.`, 409) };
  const row = await d.prepare(`INSERT INTO st_art (kind, status, look, shape, size, created) VALUES ('paint', 'painting', 1, '3:4', ?1, ?2) RETURNING id`).bind(SIZE, Date.now()).first();
  return { id: row.id };
}
async function begin(artId, photoId) {
  try { await startWorker(artId, undefined, photoId); } catch (e) { await fail(artId, e?.message || e); }
}

// Said when a request asks for something this feature does not paint.
const DRESSED = 'Pictures in the story always show people clothed, so this one was not painted. Ask again without that part.';

/** Every request about these pictures. id is the number in the address, then what is wanted of it. */
export async function photoRoutes(method, id, what, { request, url, d }) {
  const x = method === 'POST' && !id ? await request.json().catch(() => ({})) : {};
  const owner = String(x.owner ?? url.searchParams.get('owner') ?? '').slice(0, 64);

  if (method === 'POST' && !id) {
    const session = await d.prepare('SELECT id FROM st_sessions WHERE id = ?1 AND owner = ?2').bind(Number(x.sessionId) || 0, owner).first();
    if (!session) return bad('No such adventure.', 404);
    const ask = clean(x.ask, MAX_ASK);
    if (!ask) return bad('Say who you want to see.');
    if (sexual(ask)) return bad(DRESSED);
    const art = await newArt(d);
    if (art.error) return art.error;
    const top = await d.prepare('SELECT MAX(id) AS id FROM st_messages WHERE session_id = ?1').bind(session.id).first();
    const row = await d.prepare('INSERT INTO st_photos (session_id, art_id, after_id, line, ask, created) VALUES (?1, ?2, ?3, ?4, ?5, ?6) RETURNING id')
      .bind(session.id, art.id, top?.id ?? 0, String(x.line ?? '').trim().slice(0, 6000), ask, Date.now()).first();
    await begin(art.id, row.id);
    return json({ photo: await one(d, row.id) });
  }

  const photo = await d.prepare('SELECT p.*, a.status, a.mime FROM st_photos p JOIN st_sessions s ON s.id = p.session_id JOIN st_art a ON a.id = p.art_id WHERE p.id = ?1 AND s.owner = ?2')
    .bind(Number(id) || 0, owner).first();
  if (!photo) return bad('That picture is no longer there.', 404);

  if (method === 'GET' && !what) {
    if (photo.status === 'painting') await dropStale(d);
    return json({ photo: await one(d, photo.id) });
  }
  if (method === 'GET' && what === 'picture') {
    const bytes = photo.status === 'done' ? await fetchBytes(photo.art_id, 'out') : null;
    if (!bytes) return new Response('Not found', { status: 404 });
    const headers = { 'content-type': photo.mime, 'cache-control': 'private, max-age=604800, immutable', 'x-content-type-options': 'nosniff' };
    if (url.searchParams.get('save')) headers['content-disposition'] = saveAs(photo.name, photo.mime);
    return new Response(bytes, { headers });
  }
  // Another go at one that did not work, in the same place in the story.
  if (method === 'POST' && what === 'again') {
    if (photo.status !== 'failed') return json({ photo: await one(d, photo.id) });
    const art = await newArt(d);
    if (art.error) return art.error;
    await d.prepare('UPDATE st_photos SET art_id = ?2 WHERE id = ?1').bind(photo.id, art.id).run();
    await remove(d, photo.art_id);
    await begin(art.id, photo.id);
    return json({ photo: await one(d, photo.id) });
  }
  // Takes it out of the story. A finished picture stays in the art room.
  if (method === 'DELETE' && !what) {
    await forgetPhotos(d, 'id = ?1', photo.id);
    return json({ ok: true });
  }
  return bad('Unknown request.', 404);
}

const one = async (d, id) => tidy(await d.prepare(`SELECT ${COLUMNS} FROM st_photos p JOIN st_art a ON a.id = p.art_id WHERE p.id = ?1`).bind(id).first());

/** The header that names the downloaded file after the character. */
function saveAs(name, mime) {
  const file = `${String(name || 'Character').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Character'}.${mime.split('/')[1].replace('jpeg', 'jpg')}`;
  return `attachment; filename="${file.normalize('NFKD').replace(/[^\x20-\x7e]/g, '')}"; filename*=UTF-8''${encodeURIComponent(file).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

// ---- getting ready to paint, inside the background worker -------------------

const WHO = `You read the chat of a role-play story. The player has stepped out of the story to ask for a picture. Say who they want to see.

- "her", "him", "she", "he", or nobody named at all means the person the player is dealing with at the end of the story.
- "me", "myself" or "my character" means the player's character.
- A title, such as "the captain", means whoever holds it in this story.
- If it is one of the KNOWN PEOPLE, write the name exactly as it is listed. If it is someone from the story who is not listed, write their full name as the story gives it. If they have no name, write what they would be called, such as "The scarred guard".
- Only the people the player asked to see, at most three, the most important first.

Return JSON only: {"people": ["..."]}`;

async function whoIsMeant({ ask, people, sheet, character, scene, recent, summary }, settings) {
  const named = findPeople(ask, people).map((f) => f.person);
  // "a photo of me with Hannarial" names one of the two.
  const self = /\b(?:me|myself|us|my character)\b/i.test(ask.replace(/\b(?:show|give|send|let|get|paint|draw|make)\s+(?:me|us)\b/gi, ' '));
  if (named.length) return [...(self && !named.some((p) => p.sheet) ? people.filter((p) => p.sheet) : []), ...named].slice(0, MAX_PEOPLE);

  const dealing = /^DEALING WITH:\s*(.+)$/m.exec(scene)?.[1]?.trim() || '';
  const known = (name) => findPeople(name, people)[0]?.person || { name: clean(name, 80).replace(/^./, (c) => c.toUpperCase()) };
  try {
    const { data } = await askJSON(settings.extractModel, [{ role: 'system', content: WHO }, { role: 'user', content: [
      `THE REQUEST\n${ask}`,
      `KNOWN PEOPLE\n${people.map((p) => (p.sheet ? `${p.name} (the player's character)` : p.character ? `${p.name} (${p.aliases})` : p.name)).join('\n').slice(0, 6000)}`,
      `THE PLAYER'S CHARACTER: ${sheet.name}\nTHE MAIN CHARACTER OF THIS STORY: ${character.name}`,
      summary ? `THE STORY SO FAR\n${summary.slice(-2500)}` : '',
      scene ? `THE SCENE RIGHT NOW\n${scene}` : '',
      recent ? `THE LAST LINES\n${recent}` : '',
    ].filter(Boolean).join('\n\n') }], { maxTokens: 1500, temperature: 0, purpose: 'Story photos, who is meant', timeoutMs: 30_000 });
    const list = (Array.isArray(data?.people) ? data.people : []).map((n) => clean(n, 80)).filter(Boolean).slice(0, MAX_PEOPLE);
    if (list.length) return list.map(known);
  } catch { /* settled below */ }
  // No answer. A request that names nobody can only mean whoever is there.
  if (!/\b(?:the|that|this|a|an)\s+(?!phot|pic|image|portrait|paint|draw)\w+/i.test(ask)) return [known(dealing || character.name)];
  throw new Error('The painter could not tell who you meant. Ask again with their name.');
}

/** The story's own words about someone: their line in the list of people, and where they first came up. */
async function fromTheStory(d, session, name) {
  const first = callName(name);
  if (!first) return '';
  const line = String(session.summary || '').split(/\n[\s*#_]*PEOPLE\b/)[1]?.split('\n').find((l) => wordsOf(l).includes(first)) || '';
  const { results } = await d.prepare("SELECT content FROM st_messages WHERE session_id = ?1 AND role = 'assistant' AND content LIKE ?2 ORDER BY id LIMIT 3")
    .bind(session.id, `%${first.replace(/[%_]/g, '')}%`).all();
  return [line.trim(), ...results.map((m) => m.content.split(/\n+/).filter((p) => wordsOf(p).includes(first)).join(' ').slice(0, 500))].filter(Boolean).join('\n').slice(0, 1500);
}

/** What the lore says about the groups, peoples and places the story has named, most often named first. */
async function aboutTheWorld(d, text) {
  const said = text.toLowerCase();
  const { results } = await d.prepare("SELECT name, summary, details FROM st_lore WHERE kind IN ('faction', 'place', 'race')").all();
  return results.map((r) => ({ r, times: r.name.length > 3 ? said.split(r.name.toLowerCase()).length - 1 : 0 })).filter((x) => x.times)
    .sort((a, b) => b.times - a.times).slice(0, 5).map(({ r }) => `${r.name}: ${[r.summary, r.details].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 600)}`).join('\n');
}

/** "Sevenne" is "Sevenne Fellshade" if the story has said so. Also the name of the saved file. */
async function fullName(d, session, name) {
  if (wordsOf(name).length !== 1) return name;
  const { results } = await d.prepare('SELECT content FROM st_messages WHERE session_id = ?1 AND content LIKE ?2 ORDER BY id LIMIT 30').bind(session.id, `%${name.replace(/[%_]/g, '')}%`).all();
  return namesIn([session.summary, ...results.map((m) => m.content)].join('\n')).find((n) => n.toLowerCase().startsWith(`${name.toLowerCase()} `)) || name;
}

/** Wait for the reply to the line that was sent with the request: the picture shows how it ends. */
async function replyCame(d, photo) {
  for (let i = 0; photo.line && i < 20; i++) {
    const reply = await d.prepare("SELECT id FROM st_messages WHERE session_id = ?1 AND role = 'assistant' AND id > ?2 LIMIT 1").bind(photo.session_id, photo.after_id).first();
    if (reply) return;
    await new Promise((r) => setTimeout(r, 2000));
  }
}

/** How someone looks, in words and, if there is one, in a picture. */
async function howTheyLook(d, p, session) {
  const look = [];
  if (p.sheet) {
    const s = p.sheet;
    look.push([s.gender, s.race && `race: ${s.race}`, s.age && `age: ${s.age}`, s.hair && `hair: ${s.hair}`, s.eyes && `eyes: ${s.eyes}`, s.physique && `build: ${s.physique}`, s.role && `role: ${s.role}`, s.extra].filter(Boolean).join('. '));
  }
  if (p.saved?.look) look.push(p.saved.look);
  if (p.character) {
    look.push(await knownLook(p.character.name).catch(() => ''));
    const img = await d.prepare('SELECT traits FROM st_images WHERE id = ?1').bind(p.character.portrait_id ?? 0).first();
    if (!p.saved && img?.traits) look.push(img.traits);
  } else if (p.lore) {
    const row = await d.prepare('SELECT * FROM st_lore WHERE id = ?1').bind(p.lore.id).first();
    if (row) look.push(loreBody(row).replace(/\s+/g, ' ').slice(0, 1200));
  }

  const fromArt = async (id) => {
    const bytes = await fetchBytes(id, 'out');
    return bytes && bytes.length > MAX_REFERENCE ? fetchBytes(id, 'thumb') : bytes;
  };
  let picture = p.saved ? await fromArt(p.saved.art_id) : null;
  if (!picture && p.character?.portrait_id) {
    const img = await d.prepare('SELECT data FROM st_images WHERE id = ?1').bind(p.character.portrait_id).first();
    if (img) picture = new Uint8Array(img.data);
  }
  if (!picture) {
    const earlier = await d.prepare("SELECT p.art_id FROM st_photos p JOIN st_art a ON a.id = p.art_id WHERE p.session_id = ?1 AND p.name = ?2 AND a.status = 'done' ORDER BY p.id LIMIT 1").bind(session.id, p.name).first();
    if (earlier) picture = await fromArt(earlier.art_id);
  }
  const known = p.character || p.sheet;
  return { name: p.name, look: look.filter(Boolean).join('\n').slice(0, 2200), story: known ? '' : await fromTheStory(d, session, p.name), picture };
}

/**
 * Work out who was asked for, write the prompt and note it all down. Returns
 * what paint() starts from, or null if the picture is no longer wanted.
 */
export async function preparePhoto(photoId) {
  const d = db();
  const photo = await d.prepare('SELECT * FROM st_photos WHERE id = ?1').bind(photoId).first();
  if (photo) await replyCame(d, photo);
  const session = photo && await d.prepare('SELECT * FROM st_sessions WHERE id = ?1').bind(photo.session_id).first();
  if (!session) return null;
  const settings = await getSettings();
  const player = await d.prepare('SELECT sheet, background FROM st_players WHERE id = ?1').bind(session.player_id).first();
  const character = await d.prepare('SELECT name FROM st_characters WHERE id = ?1').bind(session.character_id).first() || { name: 'the main character' };
  const sheet = parse(player?.sheet, {});
  const you = sheet.name || 'the player';

  const { results: lines } = await d.prepare('SELECT role, content FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 7').bind(session.id).all();
  lines.reverse();
  // Words sent together with the request may not have been saved yet.
  if (photo.line && !lines.some((m) => m.role === 'user' && m.content === photo.line)) lines.push({ role: 'user', content: photo.line });
  const recent = lines.map((m) => `${m.role === 'user' ? you.toUpperCase() : 'STORY'}: ${m.content}`).join('\n\n').slice(-4500);
  const scene = await knownScene(session.id);
  const summary = storyPart(session.summary).slice(-1500);

  const people = await everyone(d, sheet);
  const meant = await whoIsMeant({ ask: photo.ask, people, sheet, character, scene, recent, summary: session.summary }, settings);
  for (const p of meant) if (!p.sheet && !p.character && !p.lore && !p.saved) p.name = await fullName(d, session, p.name);
  const unique = meant.filter((p, i) => meant.findIndex((q) => q.name === p.name) === i);
  const name = unique.map((p) => p.name).join(' and ').slice(0, 120);
  await d.prepare('UPDATE st_photos SET name = ?2 WHERE id = ?1').bind(photo.id, name).run();

  const pictures = [];
  const who = [];
  for (const p of unique) {
    const { picture, ...about } = await howTheyLook(d, p, session);
    if (picture) pictures.push(picture);
    who.push({ ...about, n: picture ? pictures.length : 0 });
  }
  const shape = /\b(?:wide|widescreen|landscape)\b/i.test(photo.ask) ? '16:9' : unique.length > 2 ? '4:3' : '3:4';
  const bg = parse(player?.background, {});
  const world = await aboutTheWorld(d, [scene, recent, session.summary, bg.name, bg.description, ...who.map((p) => `${p.look}\n${p.story}`)].join('\n'));
  const { prompt, refused } = await writePhoto({ ask: photo.ask, people: who, scene, recent, summary, world, player: you, shape }, settings);
  if (refused || sexual(photo.ask) || forbidden([prompt, photo.ask, ...who.map((p) => p.look)].join('\n'))) throw new Error(DRESSED);

  await d.batch([
    d.prepare('UPDATE st_art SET prompt = ?2, shape = ?3 WHERE id = ?1').bind(photo.art_id, prompt, shape),
    d.prepare('INSERT OR REPLACE INTO st_art_notes (art_id, idea) VALUES (?1, ?2)').bind(photo.art_id, `${name}, asked for in a story: ${photo.ask}`),
  ]);
  return { pictures, people: who.filter((p) => p.n).map(({ n, name: called, look }) => ({ n, name: called, look })) };
}
