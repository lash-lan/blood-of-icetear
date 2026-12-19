// The continuity checker. Before every story reply, the same model reads the
// last five replies (and what the player wrote between them) and writes short
// notes for the storyteller: where things stand, what the player's newest line
// did and whether it was respectful or insolent, what has already been said and
// must not be said again, and what should happen next.
//
// Alongside that, plain code finds phrases that have already come round in
// two or more of those replies, which models are poor at spotting themselves.
//
// If the checker fails or is slow, the reply simply goes ahead without notes.

import { db } from './db.js';
import { askText } from './llm.js';
import { RULE_DEFAULTS, fillRules } from './rules.js';
import { wornWords, weaponFidgets, namedSubjects } from './variety.js';
import { timeSkip, settleSkip, inWords, healing, clockLine, clockIn, clockDays } from './time.js';
import { eventIn, settleEvent, tellEvent, namesIn, lookBackIn } from './events.js';
import { raisesBody, oldWounds, spentEvents } from './echoes.js';

const REPLIES = 5;

/** The story part of a running summary, without the list of people at its end. */
export function storyPart(summary) {
  return String(summary || '').split(/\n[\s*#_]*PEOPLE\b/)[0].trim();
}

const STOP = new Set(('a an the and or but if then so of to in on at by for with from into onto over under up down out off as is was were be been '
  + 'are am it its it\'s this that these those there here he she they them his her their hers him you your yours i me my we us our '
  + 'not no do did does had has have just than too very can could would should will shall may might must one all any some each '
  + 'what who whom which when where why how said says').split(' '));

/** Phrases of four words or more that already appear in two or more recent replies. */
export function repeatedPhrases(replies, max = 12) {
  const words = replies.map((r) => String(r).toLowerCase().replace(/[“”"]/g, ' ').match(/[a-z]+(?:'[a-z]+)?/g) || []);
  const N = 4;
  const seenIn = new Map();
  words.forEach((w, i) => {
    const mine = new Set();
    for (let j = 0; j + N <= w.length; j++) mine.add(w.slice(j, j + N).join(' '));
    for (const g of mine) seenIn.set(g, (seenIn.get(g) || 0) + 1);
  });
  const content = (g) => g.split(' ').filter((x) => !STOP.has(x)).length;
  const repeated = (g) => (seenIn.get(g) || 0) >= 2 && content(g) >= 1;
  // Join overlapping repeated runs into the longest phrase, reading the newest reply first.
  const found = [];
  for (const w of [...words].reverse()) {
    let j = 0;
    while (j + N <= w.length) {
      if (!repeated(w.slice(j, j + N).join(' '))) { j++; continue; }
      let end = j + N;
      while (end < w.length && repeated(w.slice(end - N + 1, end + 1).join(' '))) end++;
      const phrase = w.slice(j, end).join(' ');
      if (content(phrase) >= 2 && !found.some((f) => f.includes(phrase))) found.push(phrase);
      j = end;
    }
  }
  return found.slice(0, max);
}

/** Notes for the next reply, or '' when there is nothing to check yet. */
export async function checkerNotes({ session, settings, vars }) {
  const d = db();
  // Twenty lines back, so the word counter below sees about eight replies.
  const { results: longer } = await d.prepare('SELECT id, role, content FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 20')
    .bind(session.id).all();
  longer.reverse();
  const results = longer.slice(-12);
  // Keep everything from the fifth-newest story reply onwards.
  let seen = 0;
  let from = results.length;
  for (let i = results.length - 1; i >= 0; i--) {
    if (results[i].role === 'assistant' && ++seen === REPLIES) { from = i; break; }
    from = i;
  }
  const window = results.slice(from);
  const replies = window.filter((m) => m.role === 'assistant').map((m) => m.content);
  if (!replies.length) return '';

  const newest = window.at(-1)?.role === 'user' ? window.at(-1).content : '';
  const transcript = (newest ? window.slice(0, -1) : window)
    .map((m) => `${m.role === 'user' ? 'PLAYER' : 'STORY'}: ${m.content}`).join('\n\n');

  const phrases = repeatedPhrases(replies);
  const scene = await knownScene(session.id, window.at(-1)?.role === 'user' ? window.at(-1).id : 0);
  // Subjects and habits the story keeps coming back to. Names, the place and
  // whatever the player just wrote about are left out: those are meant to recur.
  const allReplies = longer.filter((m) => m.role === 'assistant').map((m) => m.content);
  const worn = wornWords(allReplies, [newest, scene, vars.player, vars.character].join(' '));
  // Hands drifting to weapons. Twice in the last few replies makes it a habit.
  const fidgets = weaponFidgets(allReplies);
  const fidget = fidgets.length >= 2
    ? `Hands keep going to weapons in these replies, for example: ${fidgets.slice(0, 2).map((x) => `"${x}"`).join(' ')} In this reply nobody reaches for, touches, grips, rests a hand on or moves a hand toward a weapon, a hilt or a belt, unless they use the weapon right then.`
    : '';
  // Big named events from the lore (Ashwinter) that keep being brought up.
  const events = await d.prepare("SELECT name FROM st_lore WHERE kind = 'event'").all().then((r) => r.results.map((x) => x.name)).catch(() => []);
  const dwelt = namedSubjects(allReplies, events, newest);
  const dwelling = dwelt.length
    ? `${dwelt.join(' and ')} came up in the recent replies. Leave ${dwelt.length > 1 ? 'them' : 'it'} out of this reply completely: nobody mentions ${dwelt.length > 1 ? 'them' : 'it'}, the fire or the war, and the talk turns to something else.`
    : '';
  // A jump in time ("a week passes"): the notes must describe things after it.
  const skip = newest ? timeSkip(newest) : null;
  const jump = skip?.certain
    ? `THE NEWEST LINE JUMPS AHEAD IN TIME BY ${inWords(skip.days).toUpperCase()}. That is the player telling the story, not speech. Describe where things stand after that time: the earlier exchange is over, nobody is still standing where they were, and ${healing(skip.days)}. What comes next is a new moment after that time.`
    : '';
  // Something the line says happens ("she beat me up"): it is told, not said.
  const names = [vars.character, ...namesIn(transcript)];
  const event = newest ? eventIn(newest, names, await storySoFar(session, newest, names, results.at(-1).id)) : null;
  // Old injuries that the replies keep coming back to, and things the player
  // told a while ago that are long over.
  const aching = !event && !skip?.certain && !raisesBody(newest) && allReplies.slice(-4).some((r) => oldWounds(r).length)
    ? 'Old injuries keep being mentioned in these replies. Enough: in this reply nobody feels, shows, looks at or mentions an old injury. No bruises, no aching or broken ribs, no bruised face, no wincing.'
    : '';
  const told = longer.flatMap((m, i) => {
    if (m.role !== 'user' || (newest && i === longer.length - 1)) return [];
    const e = eventIn(m.content, names);
    return e ? [{ text: e.text, ago: longer.slice(i).filter((x) => x.role === 'assistant').length }] : [];
  });
  const spent = event ? [] : spentEvents(told, allReplies, newest, [vars.player, vars.character]);
  const over = spent.length
    ? `This is over and has been talked about enough: ${spent.map((s) => `"${s}"`).join(', ')}. Nobody mentions it, hints at it or punishes it again in this reply.`
    : '';
  const telling = event
    ? `IN THE NEWEST LINE THE PLAYER TELLS WHAT HAPPENS: "${event.text}". That is the player telling the story, not speech and not a thought. Nobody heard it said. It is true, and the next reply shows it happening from start to finish before anything else.`
    : '';
  let notes = '';
  try {
    const { text } = await askText(settings.rpModel, [
      { role: 'system', content: fillRules(String(settings.rulesChecker ?? '').trim() || RULE_DEFAULTS.rulesChecker, vars) },
      { role: 'user', content: [
        `${vars.player.toUpperCase()}'S NEWEST LINE, THE ONE TO JUDGE\n${newest || '(nothing new: the story simply continues)'}`,
        session.summary ? `THE STORY BEFORE THIS, IN SHORT (the past, not where things stand now)\n${storyPart(session.summary).slice(-2000)}` : '',
        scene ? `THE SCENE AS IT STOOD BEFORE THE NEWEST LINE\n${scene}` : '',
        `THE MOST RECENT REPLIES, OLDEST FIRST\n${transcript}`,
        `ONCE MORE, ${vars.player.toUpperCase()}'S NEWEST LINE, WHICH THE NEXT REPLY ANSWERS\n${newest || '(nothing new: the story simply continues)'}`,
        jump,
        telling,
        'Write the notes now.',
      ].filter(Boolean).join('\n\n') },
    ], { maxTokens: 400, temperature: 0.2, purpose: 'Story checker', timeoutMs: 20000, backups: settings.backupModels });
    notes = text.trim().slice(0, 1800);
  } catch { /* no notes this time */ }

  if (!notes && !phrases.length && !worn.length && !fidget && !dwelling && !aching && !over) return '';
  return 'CONTINUITY NOTES FROM THE CHECKER, who has read the recent replies. The next reply must follow them.\n'
    + (notes ? `${notes}\n` : '')
    + (phrases.length ? `These exact phrases have already been used more than once. Do not use them again: ${phrases.map((p) => `"${p}"`).join(', ')}.\n` : '')
    + (worn.length ? `These words have turned up in most of the recent replies. Leave them out of this reply, and drop the subject or habit behind them: ${worn.join(', ')}.\n` : '')
    + [fidget, dwelling, aching, over].filter(Boolean).join('\n');
}

/**
 * The story before a line, to tell whether what it looks back on ("after she
 * beat me") was shown already. Only fetched when the line looks back at all.
 */
async function storySoFar(session, line, names, lineId) {
  if (!lookBackIn(line, names)) return null;
  const { results } = await db().prepare('SELECT content FROM st_messages WHERE session_id = ?1 AND id < ?2 ORDER BY id DESC LIMIT 40')
    .bind(session.id, lineId).all().catch(() => ({ results: [] }));
  return [session.summary, ...results.map((m) => m.content)].join('\n');
}

// The interpreter. Lash often writes without quotation marks, mixing what the
// character says with what they do. Before each reply, the same model reads the
// newest line (with the last few lines for context) and spells out what was said
// aloud, what was done, who it was aimed at and what was meant. It runs at the
// same time as the checker, so it adds no extra wait.
export async function interpretLine({ session, settings, vars }) {
  const d = db();
  const { results } = await d.prepare('SELECT id, role, content FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 5')
    .bind(session.id).all();
  results.reverse();
  const newest = results.at(-1);
  if (!newest || newest.role !== 'user') return { text: '', dealingWith: '', scene: await knownScene(session.id), skip: null, event: null, back: '' };
  const known = await knownScene(session.id, newest.id);
  const earlier = results.slice(0, -1);
  const latest = earlier.at(-1)?.role === 'assistant' ? earlier.pop().content : '';
  const own = timeSkip(newest.content);
  const before = earlier.map((m) => `${m.role === 'user' ? vars.player.toUpperCase() : 'STORY'}: ${m.content}`).join('\n\n');
  // Something the line says happens to the player ("she beat me up").
  const names = [...new Set([vars.character, ...namesIn([known, before, latest].join('\n'))])];
  const ownEvent = eventIn(newest.content, names, await storySoFar(session, newest.content, names, newest.id));
  // Something it only mentions from before ("from when she beat me").
  const back = lookBackIn(newest.content, names);
  try {
    const { text } = await askText(settings.rpModel, [
      { role: 'system', content: fillRules(String(settings.rulesInterpreter ?? '').trim() || RULE_DEFAULTS.rulesInterpreter, vars) },
      { role: 'user', content: [
        before ? `WHAT HAPPENED BEFORE THAT\n${before.slice(-3000)}` : '',
        `THE CURRENT SCENE, as recorded before the latest story reply\n${known || '(not recorded yet: work it out from what happened before)'}`,
        latest ? `THE LATEST STORY REPLY (it may have moved the scene or brought people in)\n${latest.slice(-3000)}` : '',
        `${vars.player.toUpperCase()}'S NEWEST LINE, THE ONE TO READ\n${newest.content}`,
        own?.certain ? `In this line, "${own.phrase}" is the author moving the story ahead in time. It goes under NARRATED and TIME PASSED, never under SAID ALOUD.` : '',
        back && !ownEvent ? `In this line, "${back}" only mentions something that happened before. It is not happening again: leave it out of NARRATED.` : '',
        ownEvent ? `In this line, "${ownEvent.text}" is the author telling what happens in the story. It goes under NARRATED, never under SAID ALOUD or THOUGHTS.` : '',
        'Write the reading now.',
      ].filter(Boolean).join('\n\n') },
    ], { maxTokens: 500, temperature: 0.1, purpose: 'Reading the player', timeoutMs: 20000, backups: settings.backupModels });
    let out = text.trim().slice(0, 2100);
    // The interpreter only names the tone. What follows from it is fixed here,
    // so a careless reading cannot invent a punishment.
    out = out.replace(/TONE:\s*\**\s*(respectful|neutral|insolent)\b[^\n]*/i, (_, t) => (t.toLowerCase() === 'insolent'
      ? 'TONE: insolent. Punish it with real violence: a brutal beating, blow by blow, worse than anything so far, with moves not used before.'
      : `TONE: ${t.toLowerCase()}. Nobody hits ${vars.player} for this line.`));
    let dealingWith = heading(out, 'DEALING WITH').replace(/[."]/g, '').replace(/\(.*?\)/g, '').trim().slice(0, 80);
    if (/^(no ?one|nobody|none|nothing|n\/a|alone|unknown)\b/i.test(dealingWith)) dealingWith = '';
    // Someone named as doing it is here, and is who the player is dealing with.
    const doer = ownEvent && await fullName(ownEvent.who, names);
    if (doer) dealingWith = doer;
    const place = heading(out, 'WHERE').slice(0, 200);
    let present = heading(out, 'WHO IS HERE').slice(0, 300);
    // Whoever the player is dealing with is, by definition, here.
    const first = dealingWith.split(/\s+/)[0];
    if (first && first.length > 2 && !present.toLowerCase().includes(first.toLowerCase())) present = present ? `${present.replace(/[.\s]+$/, '')}, ${dealingWith}` : dealingWith;
    // Does the line jump ahead in time? Then the old moment is over.
    const skip = settleSkip(newest.content, heading(out, 'TIME PASSED'), heading(out, 'SAID ALOUD'));
    // Does the line tell of something happening? Then the reply shows it first.
    const event = settleEvent(newest.content, ownEvent, heading(out, 'NARRATED'), heading(out, 'SAID ALOUD'), skip, back);
    if (event) out = tellEvent(out, event, vars.player);
    if (skip) {
      out = unsay(out, skip.phrase);
      const nothing = (k) => /^["'\s]*(?:nothing|none|n\/a)?["'.\s]*$/i.test(heading(out, k));
      const open = nothing('SAID ALOUD') && nothing('DONE');
      // Nobody is still standing where they were, unless the line puts them there.
      const named = first.length > 2 && newest.content.toLowerCase().includes(first.toLowerCase());
      if (open && !named && !/\b(?:she|her|he|him|we|us|they|them|captain)\b/i.test(newest.content)) { dealingWith = ''; present = ''; }
      const same = samePlace(place, heading(known, 'WHERE')) || !place;
      const when = await clockAfter(session.id, newest.id, known, skip);
      const scene = [when, sceneText(same ? `wherever ${vars.player} would be by now${place ? ` (before the jump in time: ${place})` : ''}` : place,
        present || 'whoever would be there by now', dealingWith)].join('\n');
      // What is kept for the next line: the new place is settled by the reply itself.
      const record = [when, sceneText(same ? `somewhere new since the jump in time: take it from the latest story reply` : place, present, dealingWith)].join('\n');
      await saveScene(session.id, newest.id, known, record);
      // The stale place and people are not repeated in the reading.
      out = out.split('\n').filter((l) => !/^[\s*_#-]*(?:WHERE|WHO IS HERE|DEALING WITH)[\s*_]*:/i.test(l)).join('\n');
      return { text: out, dealingWith, scene, skip, open, event, back, saidAloud: !nothing('SAID ALOUD') };
    }
    let scene = known;
    if (place || dealingWith) {
      scene = [clockIn(known), sceneText(place, present, dealingWith)].filter(Boolean).join('\n');
      await saveScene(session.id, newest.id, known, scene);
    }
    const saidAloud = !/^["'\s]*(?:nothing|none|n\/a)?["'.\s]*$/i.test(heading(out, 'SAID ALOUD'));
    return { text: out, dealingWith, scene, skip: null, event, back, saidAloud };
  } catch {
    // No reading this time. A plain jump in time or event is still honoured.
    const skip = settleSkip(newest.content);
    if (!skip) return { text: '', dealingWith: '', scene: known, skip: null, event: ownEvent, back };
    const when = await clockAfter(session.id, newest.id, known, skip);
    const scene = `${when}\nWHERE: somewhere new since the jump in time: take it from the latest story reply`;
    await saveScene(session.id, newest.id, known, scene);
    return { text: '', dealingWith: '', scene: when, skip, open: newest.content.length - skip.phrase.length < 25, event: ownEvent, back };
  }
}

/** The full name of whoever a line names ("hannarial"), or '' for "she" or "two guards". */
async function fullName(who, names) {
  const w = String(who || '').trim().toLowerCase();
  if (w.length < 3 || /^(?:she|he|they|the|a|an|one|two|three|someone|somebody|everyone|everybody|another|her|his|their)\b/.test(w)) return '';
  const known = names.find((n) => n.toLowerCase().split(/\s+/).some((x) => x === w) || n.toLowerCase() === w);
  if (known) return known;
  const row = await db().prepare("SELECT name FROM st_lore WHERE kind = 'character' AND (name LIKE ?1 OR name LIKE ?2) ORDER BY length(name) LIMIT 1")
    .bind(w, `${w} %`).first().catch(() => null);
  return row?.name || (/^[A-Z]/.test(who) ? String(who).trim() : '');
}

async function saveScene(sessionId, upto, before, scene) {
  await db().prepare(`INSERT INTO st_scenes (session_id, upto, prev_scene, scene, updated) VALUES (?1, ?2, ?3, ?4, ?5)
    ON CONFLICT(session_id) DO UPDATE SET upto = excluded.upto, prev_scene = excluded.prev_scene, scene = excluded.scene, updated = excluded.updated`)
    .bind(sessionId, upto, before, scene, Date.now()).run().catch(() => {});
}

// The story's clock after a jump in time. The first time, the jumps in the
// player's earlier lines are added up, so adventures already under way count too.
async function clockAfter(sessionId, lineId, known, skip) {
  let days = clockDays(known);
  if (!clockIn(known)) {
    const { results } = await db().prepare("SELECT content FROM st_messages WHERE session_id = ?1 AND role = 'user' AND id < ?2")
      .bind(sessionId, lineId).all().catch(() => ({ results: [] }));
    days = results.map((m) => timeSkip(m.content)).filter((s) => s?.certain).reduce((n, s) => n + (s.days || 0), 0);
  }
  return clockLine(days + (skip.days || 0), skip);
}

/** Take a time skip out of what the interpreter listed as said aloud. */
function unsay(text, phrase) {
  return text.replace(/^([\s*_#-]*SAID ALOUD[\s*_]*:[\s*_]*)(.+)$/im, (all, head, said) => {
    const at = said.toLowerCase().indexOf(phrase.toLowerCase());
    if (at < 0) return all;
    const rest = (said.slice(0, at) + said.slice(at + phrase.length)).replace(/^["\u201c\s.,;:]+(?=["\u201c\w])/, '"').trim();
    return head + ((rest.match(/[a-z]+/gi) || []).length < 2 ? 'nothing' : rest);
  });
}

/** Whether two descriptions of a place are the same place. */
function samePlace(a, b) {
  const words = (t) => new Set((String(t).toLowerCase().match(/[a-z]{4,}/g) || []));
  const [x, y] = [words(a), words(b)];
  if (!x.size || !y.size) return false;
  return [...x].filter((w) => y.has(w)).length >= Math.min(x.size, y.size) * 0.6;
}

/** The text after one of the interpreter's headings, on its own line. */
function heading(text, name) {
  const m = String(text).match(new RegExp(`^[\\s*_#-]*${name}[\\s*_]*:[\\s*_]*(.+)$`, 'im'));
  return m ? m[1].replace(/[*_]/g, '').trim() : '';
}

function sceneText(place, present, dealingWith) {
  return [place && `WHERE: ${place}`, present && `WHO IS HERE: ${present}`, dealingWith && `DEALING WITH: ${dealingWith}`].filter(Boolean).join('\n');
}

/**
 * Where the adventure stands, as the interpreter last recorded it. When the
 * player's newest line is the one the record was made for (a fresh reply to the
 * same line), the state from before that line is the starting point.
 */
export async function knownScene(sessionId, newestUserId = 0) {
  try {
    const row = await db().prepare('SELECT upto, prev_scene, scene FROM st_scenes WHERE session_id = ?1').bind(sessionId).first();
    if (!row) return '';
    return newestUserId && row.upto === newestUserId ? row.prev_scene : row.scene;
  } catch { return ''; }
}
