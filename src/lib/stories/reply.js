// Writing one storyteller reply, from the player's line to the saved answer.
//
// This runs inside the Storyteller (storyteller.js), on Cloudflare's side,
// not tied to the player's phone. The phone only watches it. So switching to
// another app, or losing signal for a moment, no longer stops a reply: it is
// finished and saved regardless, and the phone picks it up on coming back.

import { db, getSettings, logUsage } from './db.js';
import { buildMessages } from './prompt.js';
import { askStream } from './llm.js';
import { runawayGuard } from './runaway.js';
import { fixSpeech } from './speech.js';

// What the app is sent, besides the story itself:
// The app shows only what comes after the last one of these. Sent when a
// runaway reply has been cut back, or a broken one is started again.
export const RESTART = '\u001e';
// Comes before a message for the player about something that went wrong. The
// app shows what follows it as a notice with a "Try again" button, not as story.
export const NOTE = '\u001f';
// The very last thing sent, once the reply has been saved. If the app never
// gets it, it asks the server what was actually kept.
export const END = '\u0004';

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

// Drop out-of-character asides a model sometimes adds, such as a closing
// "(What will you do?)" or "[OOC: ...]" line, and put back any speech mark it
// forgot, so that actions never read as if they were spoken.
function cleanReply(text) {
  const kept = stripNotes(text).split('\n').filter((line) => !/^\s*[([].*[)\]]\s*$/.test(line)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return fixSpeech(wholeSentences(kept));
}

// The interpreter's and checker's notes, and the rules reminder, ride along
// with the player's line. If the storyteller ever copies them back, cut them out.
function stripNotes(text) {
  return String(text).replace(/\[(HOW TO READ|CONTINUITY NOTES|THE SCENE RIGHT NOW|FRESH NAMES|TIME HAS PASSED|PLAY THIS OUT FIRST|OLD NEWS|Storyteller rules for this reply)[\s\S]*?(\]|$)/g, '');
}

// If the reply was cut off by the length limit, end it at its last complete
// sentence instead of mid-word.
function wholeSentences(text) {
  if (/[.!?…]["”’')*]*$/.test(text)) return text;
  const m = text.match(/^[\s\S]*[.!?…]["”’')*]*(?=\s)/);
  return m && m[0].length > text.length * 0.5 ? m[0].trim() : text;
}

const wordCount = (t) => t.split(/\s+/).filter(Boolean).length;

/**
 * Write the reply to an adventure's latest line (or its opening scene), passing
 * each piece to emit() as it arrives, and save it. The player's line is already
 * saved by the time this runs. Returns what the summary step needs afterwards,
 * or null if there is nothing to answer.
 */
export async function writeReply({ sessionId, begin }, emit) {
  const d = db();
  const session = await d.prepare('SELECT * FROM st_sessions WHERE id = ?1').bind(sessionId).first();
  if (!session) return null; // deleted meanwhile
  const player = await d.prepare('SELECT * FROM st_players WHERE id = ?1').bind(session.player_id).first();
  const character = await d.prepare('SELECT * FROM st_characters WHERE id = ?1').bind(session.character_id).first();
  if (!player || !character) {
    emit(NOTE + 'This adventure has lost its character.');
    return null;
  }
  const settings = await getSettings();

  const count = await d.prepare('SELECT COUNT(*) AS n FROM st_messages WHERE session_id = ?1').bind(session.id).first();
  const { messages, notes, reading, scene, skip, event } = await buildMessages({ session, character, player, settings, begin: begin || count.n === 0 });
  if (import.meta.env.DEV && skip) console.log(`\n--- TIME SKIP --- ${skip.phrase} (${skip.days} days)`);
  if (import.meta.env.DEV && event) console.log(`\n--- EVENT --- ${event.big ? 'big' : 'open'}: ${event.text}`);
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
      try { return await askStream(settings.rpModel, messages, { maxTokens: settings.replyTokens, temperature: settings.temperature, backups: settings.backupModels }); } catch (e) { last = e; }
    }
    throw last;
  };

  const dec = new TextDecoder();
  let full = '';
  let usage = null;
  let stopped = false; // cut short by the runaway guard
  let note = '';
  let tries = 1;

  // Read one reply from the storyteller as it streams in, passing it on.
  // Returns true if it arrived whole, false if it broke off.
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
            // sentence, stop the storyteller, and tell the app to show the
            // cut version instead (everything after the marker).
            full = full.slice(0, cut).trim();
            const kept = wordCount(full) >= 8;
            if (!kept) full = '';
            emit(RESTART + (kept ? full : NOTE + LOST));
            stopped = true;
            reader.cancel().catch(() => {});
            break;
          }
          emit(piece);
        }
      }
    } catch {
      failed = true;
      reader.cancel().catch(() => {});
    }
    return !failed && (stopped || wordCount(full) > 0);
  }

  try {
    let upstream = null;
    try { upstream = await open(); } catch { note = HICCUP; }
    while (upstream) {
      if (await readOne(upstream)) break;
      // It broke off. Keep what came if it is a proper reply already;
      // otherwise start again from nothing, while tries remain.
      if (wordCount(full) >= KEEP_WORDS) { note = BROKE; break; }
      if (tries >= TRIES) { full = ''; note = HICCUP; break; }
      tries++;
      full = '';
      emit(RESTART);
      try { upstream = await open(); } catch { note = HICCUP; break; }
    }
    if (note) emit((full ? '' : RESTART) + NOTE + note);
  } finally {
    await logUsage(usage?.model || settings.rpModel, 'Story replies', usage);
  }

  const reply = cleanReply(full);
  // If notes or asides had to be cut out, show the player the clean version too.
  if (reply && !note && reply !== full.trim()) emit(RESTART + reply);
  if (reply) {
    await d.prepare("INSERT INTO st_messages (session_id, role, content, created) VALUES (?1, 'assistant', ?2, ?3)").bind(session.id, reply, Date.now()).run();
  }
  await d.prepare('UPDATE st_sessions SET updated = ?2 WHERE id = ?1').bind(session.id, Date.now()).run();
  return { session, settings };
}
