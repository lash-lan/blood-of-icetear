// Turning uploaded lore into something the storyteller can use.
//
// Three jobs:
//   1. readChunk     one piece of a document in, people, places, events and
//                    the rest out, merged into st_lore
//   2. buildDossier  everything known about one primary character gathered and
//                    written up as their fixed character file, plus suggested
//                    backgrounds and roles, plus links to the lore that matters
//   3. readImage     a picture of a character in, a description of their
//                    physical traits out, so the storyteller describes them
//                    the way they actually look

import { db, ensure, loreKey, ftsQuery, indexLore, parse, getSettings } from './db.js';
import { askJSON } from './llm.js';

export const KINDS = ['person', 'place', 'event', 'faction', 'race', 'creature', 'deity', 'item', 'concept'];

const WORLD = 'Blood of Icetear, a dark fantasy world called Archavalon, written by its author Lash';

// ---- 1. one chunk -----------------------------------------------------------

export async function readChunk(chunkId) {
  await ensure();
  const d = db();
  const chunk = await d.prepare('SELECT c.*, d.title FROM st_chunks c JOIN st_docs d ON d.id = c.doc_id WHERE c.id = ?1').bind(chunkId).first();
  if (!chunk) throw new Error('No such piece.');

  const { results: chars } = await d.prepare('SELECT name, aliases FROM st_characters').all();
  const focus = chars.map((c) => [c.name, c.aliases].filter(Boolean).join(' / ')).join('; ');
  const settings = await getSettings();
  const known = await knownNamesIn(chunk.text);

  const system = [
    `You are the archivist for ${WORLD}.`,
    'You will be given one excerpt from one of the author\'s lore documents. Record every named person, place, event, faction, race, creature, deity, item and concept it contains.',
    'Record only what the excerpt says. Never invent, guess or add outside knowledge. If the excerpt only mentions something in passing, keep its entry short.',
    'Answer with JSON only, in exactly this shape:',
    '{"entries":[{"kind":"person|place|event|faction|race|creature|deity|item|concept","name":"the fullest proper name used","aliases":["other names or titles used for the same thing"],"summary":"one or two sentences saying what or who this is","details":"every fact the excerpt gives about it, as short plain sentences: appearance, personality, abilities, history, what they did, who they are connected to, when it happened","era":"the age or period, if the excerpt says","related":["names of other entries this one is directly connected to"]}]}',
    focus
      ? `These are the primary characters of the role play. When the excerpt touches any of them, capture everything about them in full, including how they speak, behave and look: ${focus}.`
      : '',
    known.length
      ? `These entries already exist in the library and appear to be mentioned here. When the excerpt is about one of them, even by a shorter name, a nickname or another spelling, use the library name exactly as written below, and put the excerpt's own wording in aliases:\n${known.join('\n')}`
      : '',
    'For anything new, spell names exactly as the excerpt spells them.',
  ].filter(Boolean).join('\n');

  const user = `Document: ${chunk.title} (part ${chunk.seq + 1})\n\n---\n${chunk.text}\n---`;

  try {
    const { data } = await askJSON(settings.extractModel, [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ], { maxTokens: 8000, purpose: 'Reading documents' });
    const entries = Array.isArray(data?.entries) ? data.entries : [];
    const saved = await mergeEntries(entries, chunk.doc_id);
    await d.prepare("UPDATE st_chunks SET done = 1, error = '' WHERE id = ?1").bind(chunkId).run();
    return { entries: entries.length, saved };
  } catch (e) {
    await d.prepare('UPDATE st_chunks SET error = ?2 WHERE id = ?1').bind(chunkId, String(e.message).slice(0, 300)).run();
    throw e;
  }
}

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

// Library entries whose name, any word of it, or a recorded alias appears in
// this text, so the reader files new facts under the existing entry instead
// of starting a second one for "Anthurian" beside "Anthurian Icetear".
const SKIP = new Set(['the', 'and', 'of', 'house', 'lord', 'lady', 'king', 'queen', 'captain', 'great', 'north', 'northern', 'city', 'forest', 'war', 'battle']);
async function knownNamesIn(text) {
  const { results } = await db().prepare('SELECT kind, name, details FROM st_lore').all();
  const lower = ` ${String(text).toLowerCase().replace(/[^a-z0-9\u00c0-\u024f]+/g, ' ')} `;
  const has = (w) => w.length >= 4 && !SKIP.has(w) && lower.includes(` ${w} `);
  const out = [];
  for (const r of results) {
    const aka = (/^Also called: (.+?)\.$/m.exec(r.details)?.[1] ?? '').split(',').map((a) => a.trim()).filter(Boolean);
    const words = [r.name, ...aka].join(' ').toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/);
    if (words.some(has)) out.push(`- ${r.name} (${r.kind})${aka.length ? `, also called ${aka.join(', ')}` : ''}`);
    if (out.length >= 150) break;
  }
  return out;
}

/** Fold freshly read entries into the lore, adding new facts to old entries. */
export async function mergeEntries(entries, docId) {
  const d = db();
  let saved = 0;
  for (const raw of entries) {
    const kind = KINDS.includes(String(raw?.kind).toLowerCase()) ? String(raw.kind).toLowerCase() : 'concept';
    const name = clip(raw?.name, 160);
    if (!name) continue;
    const key = loreKey(kind, name);
    const aliases = (Array.isArray(raw.aliases) ? raw.aliases : []).map((a) => clip(a, 120)).filter(Boolean);
    const related = (Array.isArray(raw.related) ? raw.related : []).map((a) => clip(a, 120)).filter(Boolean);
    const summary = clip(raw.summary, 600);
    const details = clip(raw.details, 3000);
    const era = clip(raw.era, 120);

    const old = await d.prepare('SELECT * FROM st_lore WHERE key = ?1').bind(key).first();
    let row;
    if (!old) {
      const aka = aliases.length ? `Also called: ${aliases.join(', ')}.\n` : '';
      row = await d.prepare(`INSERT INTO st_lore (kind, name, key, summary, details, era, related, sources, updated)
        VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9) RETURNING *`)
        .bind(kind, name, key, summary, aka + details, era, JSON.stringify(related), JSON.stringify(docId ? [docId] : []), Date.now()).first();
    } else {
      if (old.locked) continue; // hand-edited entries are left exactly as written
      let det = old.details;
      for (const a of aliases) if (!det.toLowerCase().includes(a.toLowerCase())) det = `Also called: ${a}.\n` + det;
      // Add only the sentences that are not already there.
      for (const s of details.split(/(?<=[.!?])\s+/)) {
        const t = s.trim();
        if (t.length > 3 && !det.toLowerCase().includes(t.toLowerCase().slice(0, 60))) det += (det ? ' ' : '') + t;
      }
      det = det.slice(0, 8000);
      const rel = [...new Set([...parse(old.related, []), ...related])].slice(0, 60);
      const src = [...new Set([...parse(old.sources, []), ...(docId ? [docId] : [])])];
      row = await d.prepare(`UPDATE st_lore SET summary = ?2, details = ?3, era = ?4, related = ?5, sources = ?6, updated = ?7 WHERE id = ?1 RETURNING *`)
        .bind(old.id, old.summary.length >= summary.length ? old.summary : summary, det, old.era || era, JSON.stringify(rel), JSON.stringify(src), Date.now()).first();
    }
    await indexLore(row.id, row.name, loreBody(row));
    saved++;
  }
  return saved;
}

export const loreBody = (r) => [r.summary, r.details, r.era, parse(r.related, []).join(', ')].filter(Boolean).join('\n');

// ---- 2. the character file --------------------------------------------------

const BASIC_LABELS = {
  title: 'Title', race: 'Race', age: 'Age', gender: 'Gender', era: 'Era', home: 'Home',
  appearance: 'Appearance', personality: 'Personality', speech: 'How they speak',
  role: 'Role in the world', background: 'Background', notes: 'Notes',
};

export function basicsText(c) {
  const b = parse(c.basics, {});
  const lines = [`Name: ${c.name}`];
  if (c.aliases) lines.push(`Also called: ${c.aliases}`);
  for (const [k, label] of Object.entries(BASIC_LABELS)) if (b[k]) lines.push(`${label}: ${b[k]}`);
  return lines.join('\n');
}

/** Find the lore and the raw passages most about one character. */
export async function gatherFor(c, { lore = 70, passages = 12 } = {}) {
  const d = db();
  const names = [c.name, ...String(c.aliases || '').split(/[,;/]/)].map((s) => s.trim()).filter(Boolean);
  const q = names.map((n) => `"${n.replace(/"/g, '')}"`).join(' OR ');
  const firstNames = ftsQuery(names.join(' '), 8);

  const found = new Map();
  for (const query of [q, firstNames]) {
    if (!query) continue;
    try {
      const { results } = await d.prepare(`SELECT l.* FROM st_lore_fts f JOIN st_lore l ON l.id = f.rowid
        WHERE st_lore_fts MATCH ?1 ORDER BY rank LIMIT ?2`).bind(query, lore).all();
      for (const r of results) if (!found.has(r.id)) found.set(r.id, r);
    } catch { /* a query the index cannot read is simply skipped */ }
    if (found.size >= lore) break;
  }

  let excerpts = [];
  try {
    const { results } = await d.prepare(`SELECT c.id, c.text, d.title FROM st_chunks_fts f
      JOIN st_chunks c ON c.id = f.rowid JOIN st_docs d ON d.id = c.doc_id
      WHERE st_chunks_fts MATCH ?1 ORDER BY rank LIMIT ?2`).bind(q || firstNames, passages).all();
    excerpts = results.map((r) => ({ title: r.title, text: around(r.text, names, 3500) }));
  } catch { /* no passages yet */ }

  return { lore: [...found.values()].slice(0, lore), excerpts };
}

/** The part of a long passage centred on where a name first appears. */
function around(text, names, size) {
  const low = text.toLowerCase();
  let at = -1;
  for (const n of names) {
    const i = low.indexOf(n.toLowerCase());
    if (i >= 0 && (at < 0 || i < at)) at = i;
  }
  if (text.length <= size) return text;
  const start = Math.max(0, (at < 0 ? 0 : at) - size / 4);
  return text.slice(start, start + size);
}

export async function buildDossier(characterId) {
  await ensure();
  const d = db();
  const c = await d.prepare('SELECT * FROM st_characters WHERE id = ?1').bind(characterId).first();
  if (!c) throw new Error('No such character.');
  const settings = await getSettings();
  const { lore, excerpts } = await gatherFor(c);
  const { results: imgs } = await d.prepare("SELECT traits FROM st_images WHERE character_id = ?1 AND traits != ''").bind(characterId).all();

  const loreText = lore.map((r) => `[${r.kind}] ${r.name}${r.era ? ` (${r.era})` : ''}\n${loreBody(r)}`).join('\n\n');
  const excerptText = excerpts.map((e) => `From "${e.title}":\n${e.text}`).join('\n\n---\n\n');

  const system = [
    `You are the keeper of canon for ${WORLD}.`,
    'You are writing the fixed character file for one primary character of an interactive role play. A storyteller model will play this character from your file alone, so it must be complete, specific and faithful.',
    'The author\'s own basic details come first and outrank everything else. After them, the lore records and the original passages. Never contradict the author\'s details. Never invent major facts, but you may fill small gaps in a way that fits, marking them "(inferred)".',
    'Answer with JSON only, in exactly this shape:',
    `{"dossier":"the character file as plain text with these headed sections, each a few tight sentences or short lines: IDENTITY, APPEARANCE, PERSONALITY, HOW THEY SPEAK (with three or four example lines in their voice), ABILITIES AND COMBAT, HISTORY (in order), RELATIONSHIPS (one line per person: name, who they are, how this character feels about them), PLACES, FACTIONS AND ALLEGIANCES, CANON RULES (facts the storyteller must never contradict), UNKNOWNS",
"backgrounds":[{"name":"a short title for a moment in this character's life a player could join","era":"when","description":"two or three sentences: where the character is, what is happening, what is at stake","opening":"one sentence describing the very first scene"}],
"roles":[{"name":"a role the player's own character could take in this setting, such as squire, mercenary, fellow ranger, healer, captive, rival","description":"one sentence"}],
"links":[{"name":"exact name of a lore record that matters to this character","note":"why, in a few words"}]}`,
    'Give four to six backgrounds in story order, and six to ten roles. In links, use only names that appear in the lore records given.',
  ].join('\n');

  const user = [
    'THE AUTHOR\'S BASIC DETAILS',
    basicsText(c),
    imgs.length ? `\nWHAT THEIR PICTURES SHOW\n${imgs.map((i) => i.traits).join('\n')}` : '',
    `\nLORE RECORDS (${lore.length})\n${loreText || '(none yet)'}`,
    `\nORIGINAL PASSAGES\n${excerptText || '(none yet)'}`,
  ].join('\n');

  const { data, usage } = await askJSON(settings.extractModel, [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ], { maxTokens: 12000, temperature: 0.3, purpose: 'Building character files' });

  const dossier = clip(data?.dossier, 30000);
  if (!dossier) throw new Error('The model did not return a character file.');
  const backgrounds = (Array.isArray(data.backgrounds) ? data.backgrounds : []).slice(0, 8)
    .map((b) => ({ name: clip(b.name, 120), era: clip(b.era, 120), description: clip(b.description, 900), opening: clip(b.opening, 500) }))
    .filter((b) => b.name);
  const roles = (Array.isArray(data.roles) ? data.roles : []).slice(0, 14)
    .map((r) => ({ name: clip(r.name, 80), description: clip(r.description, 300) }))
    .filter((r) => r.name);

  // Keep anything already chosen by hand. Suggestions only fill empty lists.
  const haveBg = parse(c.backgrounds, []).length > 0;
  const haveRoles = parse(c.roles, []).length > 0;
  await d.prepare(`UPDATE st_characters SET dossier = ?2, dossier_built = ?3, updated = ?3,
      backgrounds = CASE WHEN ?4 THEN backgrounds ELSE ?5 END,
      roles = CASE WHEN ?6 THEN roles ELSE ?7 END WHERE id = ?1`)
    .bind(characterId, dossier, Date.now(), haveBg ? 1 : 0, JSON.stringify(backgrounds), haveRoles ? 1 : 0, JSON.stringify(roles)).run();

  // Links: match names back to lore rows.
  const byName = new Map(lore.map((r) => [r.name.toLowerCase(), r]));
  const links = (Array.isArray(data.links) ? data.links : [])
    .map((l) => ({ row: byName.get(String(l.name ?? '').toLowerCase()), note: clip(l.note, 200) }))
    .filter((l) => l.row);
  const stmts = [d.prepare('DELETE FROM st_links WHERE character_id = ?1').bind(characterId)];
  for (const l of links) stmts.push(d.prepare('INSERT OR IGNORE INTO st_links (character_id, lore_id, note) VALUES (?1, ?2, ?3)').bind(characterId, l.row.id, l.note));
  // Anything found by name search but not chosen still counts as linked, quietly.
  for (const r of lore) stmts.push(d.prepare("INSERT OR IGNORE INTO st_links (character_id, lore_id, note) VALUES (?1, ?2, '')").bind(characterId, r.id));
  await d.batch(stmts);

  return {
    dossier, backgrounds, roles, links: links.length, loreUsed: lore.length, passagesUsed: excerpts.length,
    keptBackgrounds: haveBg, keptRoles: haveRoles, usage,
  };
}

// ---- 3. a picture -----------------------------------------------------------

export async function readImage(imageId) {
  await ensure();
  const d = db();
  const img = await d.prepare('SELECT i.*, c.name FROM st_images i JOIN st_characters c ON c.id = i.character_id WHERE i.id = ?1').bind(imageId).first();
  if (!img) throw new Error('No such picture.');
  const settings = await getSettings();
  const bytes = new Uint8Array(img.data);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const url = `data:${img.mime};base64,${btoa(bin)}`;

  const { data } = await askJSON(settings.visionModel, [
    { role: 'system', content: `You describe character art for ${WORLD}, so a storyteller can describe this person consistently. Describe only what is visible. Answer with JSON only: {"traits":"plain sentences covering: apparent age, build and height, skin, face, hair (colour, length, style), eyes, ears, any non-human features, clothing and armour, weapons, colours, distinguishing marks, bearing and mood"}` },
    { role: 'user', content: [
      { type: 'text', text: `This is ${img.name}.` },
      { type: 'image_url', image_url: { url } },
    ] },
  ], { maxTokens: 1200, purpose: 'Reading pictures' });

  const traits = clip(data?.traits, 2500);
  await d.prepare('UPDATE st_images SET traits = ?2 WHERE id = ?1').bind(imageId, traits).run();
  return { traits };
}
