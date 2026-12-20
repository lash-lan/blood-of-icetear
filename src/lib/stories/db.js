// Where Blood of Icetear Stories keeps everything.
//
// The same Cloudflare D1 database the plan and the Mist War already use, so
// nothing new has to be set up in Cloudflare. Every table here starts with
// "st_" so it can never collide with theirs, and they create themselves on
// first use.
//
// What lives here:
//   st_characters  the primary characters you can role play with
//   st_images      their portraits and reference pictures, with traits read from them
//   st_docs        uploaded lore documents
//   st_chunks      those documents cut into pieces the model can read in one go
//   st_lore        people, places, events, factions and things pulled out of the documents
//   st_links       which lore matters to which primary character
//   st_players     characters players have made
//   st_sessions    adventures, one per player character run
//   st_messages    every line of every adventure
//   st_settings    which models to use and how long replies should be
//   st_usage       every call to OpenRouter, with its model and cost
//   st_writer_chats, st_writer_msgs  the writing room's conversations
//   st_art, st_art_data  the art room's pictures, and the pictures themselves in pieces
//   st_art_people, st_art_notes  its saved characters, and what was asked and found for each picture
//   st_photos      pictures of characters a player asked for in the middle of an adventure

import { env } from 'cloudflare:workers';
import { RULE_DEFAULTS } from './rules.js';

export function db() {
  const d = env.PLAN_DB;
  if (!d) throw new Error('The stories database is not connected to this site yet.');
  return d;
}

export const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS st_misses (ip TEXT NOT NULL, at INTEGER NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS st_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS st_characters (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    aliases TEXT NOT NULL DEFAULT '',
    basics TEXT NOT NULL DEFAULT '{}',
    backgrounds TEXT NOT NULL DEFAULT '[]',
    roles TEXT NOT NULL DEFAULT '[]',
    dossier TEXT NOT NULL DEFAULT '',
    dossier_built INTEGER NOT NULL DEFAULT 0,
    portrait_id INTEGER,
    published INTEGER NOT NULL DEFAULT 1,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS st_images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    character_id INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'reference',
    mime TEXT NOT NULL,
    data BLOB NOT NULL,
    width INTEGER, height INTEGER,
    traits TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS st_images_char ON st_images (character_id)`,
  `CREATE TABLE IF NOT EXISTS st_docs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    chars INTEGER NOT NULL DEFAULT 0,
    chunks INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS st_chunks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    text TEXT NOT NULL,
    done INTEGER NOT NULL DEFAULT 0,
    error TEXT NOT NULL DEFAULT ''
  )`,
  `CREATE INDEX IF NOT EXISTS st_chunks_doc ON st_chunks (doc_id, seq)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS st_chunks_fts USING fts5(text, tokenize = 'porter unicode61')`,
  `CREATE TABLE IF NOT EXISTS st_lore (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL,
    name TEXT NOT NULL,
    key TEXT NOT NULL UNIQUE,
    summary TEXT NOT NULL DEFAULT '',
    details TEXT NOT NULL DEFAULT '',
    era TEXT NOT NULL DEFAULT '',
    related TEXT NOT NULL DEFAULT '[]',
    sources TEXT NOT NULL DEFAULT '[]',
    locked INTEGER NOT NULL DEFAULT 0,
    updated INTEGER NOT NULL
  )`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS st_lore_fts USING fts5(name, body, tokenize = 'porter unicode61')`,
  `CREATE TABLE IF NOT EXISTS st_links (
    character_id INTEGER NOT NULL,
    lore_id INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (character_id, lore_id)
  )`,
  `CREATE TABLE IF NOT EXISTS st_players (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL,
    character_id INTEGER NOT NULL,
    background TEXT NOT NULL DEFAULT '{}',
    sheet TEXT NOT NULL DEFAULT '{}',
    created INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS st_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner TEXT NOT NULL,
    player_id INTEGER NOT NULL,
    character_id INTEGER NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '',
    summarized_upto INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS st_sessions_owner ON st_sessions (owner, updated)`,
  `CREATE TABLE IF NOT EXISTS st_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    created INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS st_messages_session ON st_messages (session_id, id)`,
  // Where each adventure is right now: the place, who is there and who the
  // player is dealing with. The interpreter keeps it up to date. scene is the
  // state after the player's line with id upto, prev_scene the state before
  // it, so asking for a fresh reply to the same line starts from the right place.
  `CREATE TABLE IF NOT EXISTS st_scenes (
    session_id INTEGER PRIMARY KEY,
    upto INTEGER NOT NULL DEFAULT 0,
    prev_scene TEXT NOT NULL DEFAULT '',
    scene TEXT NOT NULL DEFAULT '',
    updated INTEGER NOT NULL
  )`,
  // One row per call to OpenRouter: which model, what for, and what it cost.
  `CREATE TABLE IF NOT EXISTS st_usage (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    model TEXT NOT NULL,
    purpose TEXT NOT NULL,
    tokens_in INTEGER NOT NULL DEFAULT 0,
    tokens_out INTEGER NOT NULL DEFAULT 0,
    cost REAL
  )`,
  `CREATE INDEX IF NOT EXISTS st_usage_at ON st_usage (at)`,
  // The writing room: conversations with the storyteller model, out of the
  // role play, for help writing stories, characters and lore.
  `CREATE TABLE IF NOT EXISTS st_writer_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL,
    updated INTEGER NOT NULL
  )`,
  // A message can carry a picture (image, as a data address) with what the
  // picture-reading model saw in it (seen), and a document's text (doc_name, doc_text).
  `CREATE TABLE IF NOT EXISTS st_writer_msgs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    chat_id INTEGER NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    image TEXT NOT NULL DEFAULT '',
    seen TEXT NOT NULL DEFAULT '',
    doc_name TEXT NOT NULL DEFAULT '',
    doc_text TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS st_writer_msgs_chat ON st_writer_msgs (chat_id, id)`,
  // The art room. kind is 'paint' or 'upload', status is 'painting', 'saving',
  // 'done' or 'failed', inputs lists the pictures it was made from.
  `CREATE TABLE IF NOT EXISTS st_art (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL DEFAULT 'paint',
    status TEXT NOT NULL,
    prompt TEXT NOT NULL DEFAULT '',
    look INTEGER NOT NULL DEFAULT 0,
    shape TEXT NOT NULL DEFAULT '',
    size TEXT NOT NULL DEFAULT '',
    inputs TEXT NOT NULL DEFAULT '[]',
    error TEXT NOT NULL DEFAULT '',
    mime TEXT NOT NULL DEFAULT '',
    width INTEGER, height INTEGER,
    bytes INTEGER NOT NULL DEFAULT 0,
    cost REAL NOT NULL DEFAULT 0,
    created INTEGER NOT NULL
  )`,
  // The pictures: 'out' is the full picture, 'thumb' a small copy. One row
  // cannot hold a large picture, so each is cut into pieces.
  `CREATE TABLE IF NOT EXISTS st_art_data (
    art_id INTEGER NOT NULL,
    kind TEXT NOT NULL,
    seq INTEGER NOT NULL,
    data BLOB NOT NULL,
    PRIMARY KEY (art_id, kind, seq)
  )`,
  // The art room's saved characters: a name, how they look, and the picture
  // on the wall that shows them.
  `CREATE TABLE IF NOT EXISTS st_art_people (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    look TEXT NOT NULL DEFAULT '',
    art_id INTEGER NOT NULL,
    created INTEGER NOT NULL
  )`,
  // About each painted picture: the author's own words if the prompt writer
  // turned them into the prompt (idea), which of its pictures were saved
  // characters (people), whether picture 1 was being changed, and what the
  // checker found (report). checking is '', 'wanted', 'checking', 'done' or 'failed'.
  `CREATE TABLE IF NOT EXISTS st_art_notes (
    art_id INTEGER PRIMARY KEY,
    idea TEXT NOT NULL DEFAULT '',
    people TEXT NOT NULL DEFAULT '[]',
    changing INTEGER NOT NULL DEFAULT 0,
    checking TEXT NOT NULL DEFAULT '',
    report TEXT NOT NULL DEFAULT '{}',
    checked INTEGER NOT NULL DEFAULT 0
  )`,
  // Pictures asked for in an adventure, "[photo of Hannarial]". ask is what stood
  // in the brackets, line whatever else was sent with it, after_id the last
  // line of the story before it, name who it turned out to be. The picture
  // itself is in st_art, so it can be found in the art room as well.
  `CREATE TABLE IF NOT EXISTS st_photos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL,
    art_id INTEGER NOT NULL,
    after_id INTEGER NOT NULL DEFAULT 0,
    line TEXT NOT NULL DEFAULT '',
    ask TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT '',
    created INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS st_photos_session ON st_photos (session_id)`,
];

let ready = false;
export async function ensure() {
  if (ready) return;
  const d = db();
  await d.batch(SCHEMA.map((s) => d.prepare(s)));
  ready = true;
}

// ---- settings -------------------------------------------------------------

export const DEFAULT_SETTINGS = {
  // The storyteller. Asked for by name.
  rpModel: 'thedrummer/cydonia-24b-v4.1',
  // Used instead, in this order, when the storyteller is busy or down. Cydonia
  // has a single provider, which turns requests away now and then. Skyfall is
  // by the same maker, Mistral Nemo has several providers.
  backupModels: 'thedrummer/skyfall-36b-v2, mistralai/mistral-nemo',
  // Reads documents and pictures and builds the character files. Cydonia can
  // neither see pictures nor reliably answer in strict JSON, so this is a
  // different model, and it can be changed in the admin settings.
  extractModel: 'google/gemini-3.8-flash',
  visionModel: 'google/gemini-3.8-flash',
  temperature: 0.85,
  replyTokens: 700,
  replyWords: 100,
  loreEntries: 10,
  loreExcerpts: 3,
  // 1 = before each reply, the continuity checker reads the last five replies
  // and writes notes for the storyteller. 0 = off.
  checker: 1,
  // 1 = before each reply, the interpreter reads the player's newest line and
  // spells out what was said aloud, what was done and who it was aimed at.
  interpreter: 1,
  // The storyteller's written instructions, editable on the Rules tab.
  ...RULE_DEFAULTS,
};

export async function getSettings() {
  await ensure();
  const { results } = await db().prepare('SELECT key, value FROM st_settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) {
    try { s[r.key] = JSON.parse(r.value); } catch { /* ignore a bad row */ }
  }
  return s;
}

export async function saveSettings(patch) {
  await ensure();
  const d = db();
  const stmts = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULT_SETTINGS)) continue;
    stmts.push(d.prepare('INSERT INTO st_settings (key, value) VALUES (?1, ?2) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, JSON.stringify(v)));
  }
  if (stmts.length) await d.batch(stmts);
  return getSettings();
}

// ---- small helpers ---------------------------------------------------------

export const parse = (s, fallback) => {
  try { return JSON.parse(s); } catch { return fallback; }
};

/** A lore entry's identity: its kind and its name, lower case, punctuation gone. */
export const loreKey = (kind, name) =>
  `${String(kind).toLowerCase().trim()}|${String(name).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()}`;

/**
 * Turn free text into a safe full-text query: words only, joined with OR, so
 * a stray quote or bracket in a message can never break the search.
 */
export function ftsQuery(text, max = 24) {
  const stop = new Set('the a an and or but of to in on at for with from by is are was were be been it its this that these those you your i me my we our he she they them his her their as not no so do does did have has had will would can could should what who whom which when where why how there here then than into onto out up down over under again just also very more most some any all'.split(' '));
  const words = String(text).toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .match(/[a-z][a-z0-9']{2,}/g) ?? [];
  const seen = new Set();
  const keep = [];
  for (const w0 of words) {
    const w = w0.replace(/'/g, '');
    if (stop.has(w) || seen.has(w)) continue;
    seen.add(w);
    keep.push(`"${w}"`);
    if (keep.length >= max) break;
  }
  return keep.join(' OR ');
}

export async function indexLore(id, name, body) {
  const d = db();
  await d.batch([
    d.prepare('DELETE FROM st_lore_fts WHERE rowid = ?1').bind(id),
    d.prepare('INSERT INTO st_lore_fts (rowid, name, body) VALUES (?1, ?2, ?3)').bind(id, name, body),
  ]);
}

/** Note one OpenRouter call. Never lets a bookkeeping problem break a reply. */
export async function logUsage(model, purpose, usage) {
  try {
    await ensure();
    await db().prepare('INSERT INTO st_usage (at, model, purpose, tokens_in, tokens_out, cost) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(Date.now(), String(model).slice(0, 120), String(purpose).slice(0, 40),
        Number(usage?.prompt_tokens) || 0, Number(usage?.completion_tokens) || 0,
        Number.isFinite(Number(usage?.cost)) ? Number(usage.cost) : null).run();
  } catch { /* the reply matters more than the ledger */ }
}
