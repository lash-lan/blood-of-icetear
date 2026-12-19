// What the storyteller is told before every reply.
//
// Order matters. Background goes first, the rules it must obey go last, closest
// to the reply being written, because that is where models pay most attention.
//
// Each turn the storyteller gets:
//   - the primary character's fixed character file
//   - the moment in their life the player chose
//   - the player's own character sheet
//   - the lore most relevant to what is happening right now, looked up fresh
//     each turn from the words of the last few messages
//   - a running summary of everything older than the recent conversation
//   - the recent conversation itself

import { db, parse, ftsQuery } from './db.js';
import { basicsText, loreBody } from './extract.js';
import { askText } from './llm.js';
import { RULE_DEFAULTS, fillRules } from './rules.js';
import { checkerNotes, interpretLine, knownScene } from './checker.js';
import { freshNames } from './variety.js';
import { settleSkip, skipNote } from './time.js';
import { fixSpeech } from './speech.js';
import { eventIn, eventNote, asTold, backNote } from './events.js';
import { raisesBody, blows, tidyNotes, withoutEchoes } from './echoes.js';

// How many recent lines are sent word for word. Older ones live in the summary.
export const WINDOW = 30;
// How far past the window the conversation may run before it is folded into the summary.
const FOLD_AFTER = 16;

export function sheetText(sheet, background) {
  const s = sheet || {};
  const lines = [
    `Name: ${s.name || 'unnamed'}`,
    s.race && `Race: ${s.race}`,
    s.gender && `Gender: ${s.gender}`,
    s.age && `Age: ${s.age}`,
    s.hair && `Hair: ${s.hair}`,
    s.eyes && `Eyes: ${s.eyes}`,
    s.physique && `Physique: ${s.physique}`,
    s.skills && `Skills: ${s.skills}`,
    s.role && `Role: ${s.role}${s.roleDescription ? `, ${s.roleDescription}` : ''}`,
    s.extra && `Other details: ${s.extra}`,
  ].filter(Boolean);
  return lines.join('\n');
}

/** The lore that matters this turn, preferring what is linked to the character. */
export async function relevantLore(characterId, recentText, settings) {
  const d = db();
  const q = ftsQuery(recentText, 30);
  const picked = new Map();
  if (q) {
    try {
      const { results } = await d.prepare(`SELECT l.*, (l.id IN (SELECT lore_id FROM st_links WHERE character_id = ?3)) AS linked
        FROM st_lore_fts f JOIN st_lore l ON l.id = f.rowid
        WHERE st_lore_fts MATCH ?1 ORDER BY linked DESC, rank LIMIT ?2`).bind(q, settings.loreEntries * 2, characterId).all();
      for (const r of results) if (picked.size < settings.loreEntries) picked.set(r.id, r);
    } catch { /* fall back to the linked list below */ }
  }
  let excerpts = [];
  if (q && settings.loreExcerpts > 0) {
    try {
      const { results } = await d.prepare(`SELECT c.text, dd.title FROM st_chunks_fts f JOIN st_chunks c ON c.id = f.rowid
        JOIN st_docs dd ON dd.id = c.doc_id WHERE st_chunks_fts MATCH ?1 ORDER BY rank LIMIT ?2`).bind(q, settings.loreExcerpts).all();
      excerpts = results.map((r) => ({ title: r.title, text: r.text.slice(0, 2500) }));
    } catch { /* nothing to add */ }
  }
  return { lore: [...picked.values()], excerpts };
}

/** The lore entry for the person the player is dealing with, if it is not the main character. */
async function focusCharacter(who, character) {
  const name = String(who || '').trim();
  if (!name || name.length < 3) return null;
  const first = name.split(/\s+/)[0];
  if (character.name.toLowerCase().includes(first.toLowerCase())) return null;
  try {
    const row = await db().prepare("SELECT * FROM st_lore WHERE name LIKE ?1 OR name LIKE ?2 ORDER BY (kind = 'character') DESC, length(details) DESC LIMIT 1")
      .bind(name, `${first}%`).first();
    if (!row) return null;
    return { name: row.name, text: loreBody(row).slice(0, 3000) };
  } catch { return null; }
}

/** Every name in the lore, so made-up names never clash with them. */
async function loreNames() {
  try {
    const { results } = await db().prepare('SELECT name FROM st_lore').all();
    return results.map((r) => r.name);
  } catch { return []; }
}

/** Fold older lines into the running summary once the conversation runs long. */
export async function foldIfNeeded(session, settings) {
  const d = db();
  // Read the summary afresh: a fold started after an earlier reply may have
  // finished since this request began.
  const now = await d.prepare('SELECT summary, summarized_upto FROM st_sessions WHERE id = ?1').bind(session.id).first();
  if (now) session = { ...session, summary: now.summary, summarized_upto: now.summarized_upto };
  const { results: all } = await d.prepare('SELECT id, role, content FROM st_messages WHERE session_id = ?1 AND id > ?2 ORDER BY id')
    .bind(session.id, session.summarized_upto).all();
  if (all.length <= WINDOW + FOLD_AFTER) return session;
  const old = all.slice(0, all.length - WINDOW);
  const transcript = old.map((m) => `${m.role === 'user' ? 'PLAYER' : 'STORY'}: ${m.content}`).join('\n\n');
  // Now and then the story model slips back into role play and rewrites the
  // whole transcript instead of summing it up. That would replace the real
  // summary, so an answer that long is asked for once more, then given up on
  // (the fold is simply tried again after the next reply).
  for (let attempt = 0; attempt < 2; attempt++) {
    const text = await summarize(settings, session, transcript);
    if (!text || text.split(/\s+/).length > 1100) continue;
    const upto = old[old.length - 1].id;
    await d.prepare('UPDATE st_sessions SET summary = ?2, summarized_upto = ?3 WHERE id = ?1').bind(session.id, text, upto).run();
    return { ...session, summary: text, summarized_upto: upto };
  }
  return session;
}

async function summarize(settings, session, transcript) {
  const { text } = await askText(settings.rpModel, [
    { role: 'system', content: 'You keep the record of an ongoing role play. Rewrite the story so far as one running summary in plain past-tense prose: what happened, in order, who was met, what was learned, promises, items gained or lost, relationships changed, and where everyone is now. Say each thing once. Squeeze whatever is over and settled (a beating, a quarrel, a kiss, a mistake, an ordinary day of work) into a few words, and the older it is, the fewer. Give the room to what is still open: tasks under way, orders, promises, debts, threats, secrets, and how each person now stands with the player. Leave out wounds unless they have not healed and still stop the player from doing something. Say plainly when something happened in private between the player and one person, so it is clear who knows what. When time passes (a night, a week, a month), say how much, so it stays clear how long ago things happened. Keep every name. Keep the story under 500 words. Then, on a new line, write the heading PEOPLE and list everyone met besides the player, one line each: their name, who they are, and their personality in a few words, so they stay the same person. Write nothing but the summary and the list.' },
    { role: 'user', content: `THE SUMMARY SO FAR\n${session.summary || '(the story has just begun)'}\n\nWHAT HAPPENED SINCE\n${transcript}` },
  ], { maxTokens: 1800, temperature: 0.3, purpose: 'Story summaries', timeoutMs: 60000, backups: settings.backupModels });
  return text.trim();
}

export async function buildMessages({ session, character, player, settings, begin }) {
  const d = db();
  const sheet = parse(player.sheet, {});
  const bg = parse(player.background, {});
  const { results: recent } = await d.prepare('SELECT role, content FROM st_messages WHERE session_id = ?1 AND id > ?2 ORDER BY id DESC LIMIT ?3')
    .bind(session.id, session.summarized_upto, WINDOW).all();
  recent.reverse();

  const name = character.name;
  const you = sheet.name || 'the player';
  // The written rules live in rules.js and can be edited on the admin page.
  const vars = {
    character: name, CHARACTER: name.toUpperCase(), player: you, words: settings.replyWords,
    paragraphs: Math.max(3, Math.round(settings.replyWords / 13)),
    situation: bg.opening ? `, in this situation: ${bg.opening}` : '',
  };
  // The extra rules for human players apply when the player's race says human.
  const isHuman = /\bhuman\b/i.test(String(sheet.race || ''));
  const rule = (k) => fillRules(String(settings[k] ?? '').trim() || RULE_DEFAULTS[k], vars);
  // The checker and the interpreter read the conversation at the same time.
  const notesP = settings.checker && !begin ? checkerNotes({ session, settings, vars }).catch(() => '') : Promise.resolve('');
  const reading = settings.interpreter && !begin ? await interpretLine({ session, settings, vars }).catch(() => ({ text: '', dealingWith: '', scene: '' })) : { text: '', dealingWith: '', scene: '' };
  // Where the adventure is right now, as the interpreter recorded it.
  const scene = begin ? '' : (reading.scene || await knownScene(session.id));
  // Whether the player's line jumps ahead in time ("a month passes").
  const newestLine = !begin && recent.at(-1)?.role === 'user' ? recent.at(-1).content : '';
  const skip = newestLine ? (reading.skip || settleSkip(newestLine)) : null;
  // Whether it tells of something happening ("she beat me up because she is angry").
  const event = newestLine ? (reading.event ?? eventIn(newestLine, [name])) : null;

  // The lore for this turn, looked up from the latest lines and from whoever
  // the player is dealing with right now.
  const lookFor = [reading.dealingWith, scene, bg.name, bg.description, ...recent.slice(-4).map((m) => m.content)].join(' ').slice(-3000);
  const { lore, excerpts } = await relevantLore(character.id, lookFor, settings);
  const focus = await focusCharacter(reading.dealingWith, character);

  const { results: imgs } = await d.prepare("SELECT traits FROM st_images WHERE character_id = ?1 AND traits != '' ORDER BY kind = 'portrait' DESC LIMIT 2").bind(character.id).all();

  const parts = [
    rule('rulesIntro'),

    `THE CHARACTER FILE FOR ${name.toUpperCase()}. This is canon. Play ${name} exactly as written here: their voice, their temper, their history, their loyalties.\n───\n${character.dossier || basicsText(character)}\n───`,

    imgs.length ? `HOW ${name.toUpperCase()} LOOKS, FROM THE ARTWORK\n${imgs.map((i) => i.traits).join('\n')}` : '',

    bg.name ? `WHERE THE STORY IS SET\n${bg.name}${bg.era ? ` (${bg.era})` : ''}\n${bg.description || ''}${bg.opening ? `\nOpening scene: ${bg.opening}` : ''}` : '',

    `THE PLAYER'S CHARACTER\n${sheetText(sheet, bg)}`,

    session.summary ? `THE STORY SO FAR. This is the past, and it is for you only, so that nothing you write contradicts it. It is over: do not retell it, bring it up or look back at it, unless ${you}'s newest line does. Each person in it knows only what they were there for, what was public, or what they were told. Where things stand now is given beside ${you}'s newest line.\n${session.summary}` : '',

    focus ? `THE CHARACTER ${you.toUpperCase()} IS DEALING WITH RIGHT NOW: ${focus.name.toUpperCase()}. Play ${focus.name} true to this: their voice, their temper, their history.\n${focus.text}` : '',

    lore.length ? `WORLD LORE, BACKGROUND KNOWLEDGE ONLY. Use it when it fits, and never contradict it. The people and places named here are not in the scene unless the scene says so.\n${lore.map((r) => `- ${r.name} [${r.kind}]: ${loreBody(r).replace(/\n/g, ' ').slice(0, 700)}`).join('\n')}` : '',

    excerpts.length ? `PASSAGES FROM THE AUTHOR'S OWN WRITING, for tone and detail only. Their events, places and people are not part of this scene\n${excerpts.map((e) => `From "${e.title}":\n${e.text}`).join('\n\n')}` : '',

    rule('rulesMain'),

    isHuman ? rule('rulesHumans') : '',
  ].filter(Boolean);

  const messages = [{ role: 'system', content: parts.join('\n\n') }];
  // The storyteller copies its own habits from its earlier replies, so it is
  // shown them without the sentences that only look back at old injuries.
  const copy = (m) => fixSpeech(withoutEchoes(m.content));
  for (const m of recent) messages.push(m.role === 'user' ? { role: 'user', content: m.content } : { role: 'assistant', content: copy(m) });

  if (begin) {
    messages.push({
      role: 'user',
      content: rule('rulesOpening'),
    });
  } else if (messages[messages.length - 1].role !== 'user') {
    messages.push({ role: 'user', content: '(Continue the scene.)' });
  }

  // Small models follow rules best when the rules sit right beside the newest
  // line, so the most important ones ride along with it every turn. Only the
  // copy sent to the model carries this; the saved conversation does not.
  const last = messages[messages.length - 1];
  if (event) last.content = asTold(last.content, { player: you, saidAloud: reading.saidAloud });
  if (reading.text) last.content += `\n\n[HOW TO READ ${you.toUpperCase()}'S LINE, from the interpreter. Treat what it lists as said aloud as spoken words, and what it lists as done as actions, whether or not the player used quotation marks. What it lists as narrated is the player telling the story: it is true and it really happens, so show it and carry on from it, but nobody heard it said and nobody answers it as if it were speech. What it lists as thoughts stays inside ${you}'s head: nobody hears it, knows it or reacts to it. ${(skip || event) && !reading.dealingWith ? '' : `${you} is dealing with ${reading.dealingWith || 'the character named below'}, so that character is the one who answers.`}\n${reading.text}]`;
  if (scene) last.content += `\n\n[THE SCENE RIGHT NOW, private, never mention or describe it in the reply. This reply happens here, with these people. Do not move to another place and do not bring in anyone who is not here, unless ${you}'s line does it.\n${scene}\n${reading.dealingWith || 'Everyone here'} knows only what they saw or heard themselves, what was public, or what they were told. Anything ${you} said or did in private with someone else is unknown to them.]`;
  let notes = await notesP;
  // Only what matters now is passed on: wounds when the line or the last reply
  // is about them, and secrets while someone new is in the scene.
  const replies = recent.filter((m) => m.role !== 'user').map((m) => m.content);
  const who = String(reading.dealingWith || '').split(/\s+/)[0];
  notes = tidyNotes(notes, {
    wounds: !!event || raisesBody(newestLine) || blows(replies.at(-1)),
    dealingWith: reading.dealingWith,
    settled: who.length > 2 && replies.slice(-4).filter((r) => r.includes(who)).length >= 3,
  });
  // The checker sometimes still asks for an answer to a line nobody said.
  if (event) notes = notes.replace(/^([\s*_#-]*ANSWER THIS[\s*_]*:).*$/im, (_, head) => `${head} first show what the line tells of happening, from start to finish, and then what comes after it.`);
  if (notes) last.content += '\n\n[' + notes + ']';
  // Something the line only mentions from before must not be played out again.
  if (reading.back && !event) last.content += `\n\n[${backNote(reading.back, { player: you })}]`;
  // Names ready for anyone new, so nobody stays "the elf", and the storyteller
  // does not keep reaching for the same few names.
  const used = [session.summary, ...recent.map((m) => m.content), (await loreNames()).join(' ')].join(' ');
  const names = freshNames(used).join(', ');
  // The opening instruction is one sentence in brackets: the names go inside it,
  // so the opening does not imitate a block of notes.
  if (begin) last.content = last.content.replace(/\)\s*$/, ` If the character who meets ${you} is not someone from the character file, give them one of these names: ${names}.)`);
  else last.content += `\n\n[FRESH NAMES. If someone who has not been in the story before speaks or acts in this reply, give them one of these names, and give them a sharp, cruel personality of their own: ${names}. Do not bring anyone in just to use a name.]`;
  last.content += '\n\n[' + rule('rulesReminder') + (isHuman ? ` ${you} is human: follow the rules for human players.` : '') + ']';
  // After a jump in time, its instructions come last of all: they overrule the
  // rules about staying put, which would otherwise freeze everyone in place.
  if (skip) last.content += `\n\n[${skipNote(skip, { player: you, character: name, open: reading.open ?? true })}]`;
  // What the player says happens is played out first, before anything else.
  if (event) last.content += `\n\n[${eventNote(event, { player: you, dealingWith: reading.dealingWith, skip })}]`;
  return { messages, loreUsed: lore.map((r) => r.name), notes, reading: reading.text, scene, skip, event };
}
