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

const REPLIES = 5;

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
  const { results } = await d.prepare('SELECT role, content FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 12')
    .bind(session.id).all();
  results.reverse();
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
  let notes = '';
  try {
    const { text } = await askText(settings.rpModel, [
      { role: 'system', content: fillRules(String(settings.rulesChecker ?? '').trim() || RULE_DEFAULTS.rulesChecker, vars) },
      { role: 'user', content: [
        `${vars.player.toUpperCase()}'S NEWEST LINE, THE ONE TO JUDGE\n${newest || '(nothing new: the story simply continues)'}`,
        session.summary ? `THE STORY BEFORE THIS, IN SHORT\n${session.summary.slice(-2000)}` : '',
        `THE MOST RECENT REPLIES, OLDEST FIRST\n${transcript}`,
        `ONCE MORE, ${vars.player.toUpperCase()}'S NEWEST LINE, WHICH THE NEXT REPLY ANSWERS\n${newest || '(nothing new: the story simply continues)'}`,
        'Write the notes now.',
      ].filter(Boolean).join('\n\n') },
    ], { maxTokens: 320, temperature: 0.2, purpose: 'Story checker', timeoutMs: 20000 });
    notes = text.trim().slice(0, 1500);
  } catch { /* no notes this time */ }

  if (!notes && !phrases.length) return '';
  return 'CONTINUITY NOTES FROM THE CHECKER, who has read the recent replies. The next reply must follow them.\n'
    + (notes ? `${notes}\n` : '')
    + (phrases.length ? `These exact phrases have already been used more than once. Do not use them again: ${phrases.map((p) => `"${p}"`).join(', ')}.` : '');
}

// The interpreter. Lash often writes without quotation marks, mixing what the
// character says with what they do. Before each reply, the same model reads the
// newest line (with the last few lines for context) and spells out what was said
// aloud, what was done, who it was aimed at and what was meant. It runs at the
// same time as the checker, so it adds no extra wait.
export async function interpretLine({ session, settings, vars }) {
  const d = db();
  const { results } = await d.prepare('SELECT role, content FROM st_messages WHERE session_id = ?1 ORDER BY id DESC LIMIT 5')
    .bind(session.id).all();
  results.reverse();
  const newest = results.at(-1);
  if (!newest || newest.role !== 'user') return { text: '', dealingWith: '' };
  const before = results.slice(0, -1).map((m) => `${m.role === 'user' ? vars.player.toUpperCase() : 'STORY'}: ${m.content}`).join('\n\n');
  try {
    const { text } = await askText(settings.rpModel, [
      { role: 'system', content: fillRules(String(settings.rulesInterpreter ?? '').trim() || RULE_DEFAULTS.rulesInterpreter, vars) },
      { role: 'user', content: [
        before ? `WHAT HAPPENED JUST BEFORE\n${before.slice(-4000)}` : '',
        `${vars.player.toUpperCase()}'S NEWEST LINE, THE ONE TO READ\n${newest.content}`,
        'Write the reading now.',
      ].filter(Boolean).join('\n\n') },
    ], { maxTokens: 260, temperature: 0.1, purpose: 'Reading the player', timeoutMs: 20000 });
    let out = text.trim().slice(0, 1200);
    // The interpreter only names the tone. What follows from it is fixed here,
    // so a careless reading cannot invent a punishment.
    out = out.replace(/TONE:\s*\**\s*(respectful|neutral|insolent)\b[^\n]*/i, (_, t) => (t.toLowerCase() === 'insolent'
      ? 'TONE: insolent. Punish it with real violence: a brutal beating, blow by blow, worse than anything so far, with moves not used before.'
      : `TONE: ${t.toLowerCase()}. Nobody hits ${vars.player} for this line.`));
    const m = out.match(/DEALING WITH:\s*\**\s*([^\n]+)/i);
    const dealingWith = m ? m[1].replace(/[*."]/g, '').replace(/\(.*?\)/g, '').trim().slice(0, 80) : '';
    return { text: out, dealingWith };
  } catch {
    return { text: '', dealingWith: '' };
  }
}
