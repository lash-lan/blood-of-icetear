// The writing room: talking to the storyteller model directly, out of the role
// play, for help writing stories, scenes, characters, names and lore.
//
// Each answer is written by the same kind of background worker as the story
// replies (storyteller.js), so it carries on if the phone switches apps, and
// it uses the same stream markers, so the page reads it the same way.

import { db, getSettings, logUsage } from './db.js';
import { askStream, askText } from './llm.js';
import { relevantLore } from './prompt.js';
import { basicsText, loreBody } from './extract.js';
import { NOTE, RESTART } from './reply.js';

// How much of the conversation is sent each time, newest first.
const HISTORY_CHARS = 60000;
const ANSWER_TOKENS = 1800;
const TRIES = 3;
const SILENCE_MS = 30000;

const ROLE = `You are a writing partner for the author of Blood of Icetear, a grounded dark fantasy for adults set in the world of Archavalon. You are not playing a role here and you are not the storyteller of the role play: you talk with the author directly, as a fellow writer.

You help with whatever the author asks: writing scenes and chapters, developing characters, dialogue, names, plots and twists, lore, places, cultures, politics, and reworking or critiquing the author's own text. This is fiction for adults. Violence, cruelty, death, sex and moral darkness are part of it: write them as the author asks, without warnings, disclaimers or moralising.

How to answer:
- Do what was asked, directly. No preamble, and do not repeat the question back.
- When asked to write prose, write it in full, grounded and vivid, in the tone of the author's world, not purple or flowery.
- When asked for ideas or names, give several clearly different ones.
- Use the lore below and never contradict it. If the lore does not cover something, say so briefly and offer options that would fit.
- Keep your own commentary short. The author wants material, not a lecture.
- Write plain text. Never put an answer inside a code block.`;

/** The background for one answer: the main characters and the lore that matches the conversation. */
async function background(recentText, settings) {
  const d = db();
  const parts = [];
  const { results: chars } = await d.prepare('SELECT id, name, aliases, basics, dossier FROM st_characters ORDER BY name').all();
  if (chars.length) parts.push(`THE MAIN CHARACTERS\n${chars.map((c) => `- ${c.name}${c.aliases ? ` (${c.aliases})` : ''}`).join('\n')}`);
  // A main character named in the recent conversation gets their whole file.
  const low = recentText.toLowerCase();
  for (const c of chars) {
    const names = [c.name, c.name.split(/\s+/)[0], ...String(c.aliases || '').split(',')].map((n) => n.trim().toLowerCase()).filter((n) => n.length > 2);
    if (names.some((n) => low.includes(n))) parts.push(`THE CHARACTER FILE FOR ${c.name.toUpperCase()}\n${(c.dossier || basicsText(c)).slice(0, 9000)}`);
  }
  const { lore, excerpts } = await relevantLore(0, recentText.slice(-3000), { ...settings, loreEntries: Math.max(settings.loreEntries, 12) });
  if (lore.length) parts.push(`WORLD LORE THAT MATCHES THE CONVERSATION\n${lore.map((r) => `- ${r.name} [${r.kind}]: ${loreBody(r).replace(/\n/g, ' ').slice(0, 900)}`).join('\n')}`);
  if (excerpts.length) parts.push(`PASSAGES FROM THE AUTHOR'S OWN WRITING, for voice and detail\n${excerpts.map((e) => `From "${e.title}":\n${e.text}`).join('\n\n')}`);
  return parts.join('\n\n');
}

// The storyteller model cannot see pictures, so a model that can describes
// each one first, and the description goes into the conversation.
const LOOK = `You describe pictures for the author of Blood of Icetear, a grounded dark fantasy, so that a writing partner who cannot see can work with them. Describe exactly what is visible, in plain, specific sentences. Never guess at a name.
For a person or creature, cover: apparent race and age, height and build, skin, face and features, hair (colour, length, style), eyes, ears, any non-human features, clothing and armour, weapons, colours, scars, tattoos and other distinguishing marks, posture, expression and mood, and the art style.
For anything else, describe the setting, objects, colours, light, mood and style. Copy any writing in the picture word for word.
If the author's message asks about something particular in the picture, describe that most carefully.`;

/** What a picture shows, from the picture-reading model. */
async function lookAt(image, text, settings) {
  try {
    const { text: seen } = await askText(settings.visionModel, [
      { role: 'system', content: LOOK },
      { role: 'user', content: [
        { type: 'text', text: text ? `The author's message with the picture: ${text}` : 'The author sent this picture.' },
        { type: 'image_url', image_url: { url: image } },
      ] },
    // Generous room: this model thinks before it answers, and the thinking
    // counts against the limit.
    ], { maxTokens: 4000, temperature: 0.2, purpose: 'Reading pictures', timeoutMs: 90000 });
    return seen.trim().slice(0, 6000) || '(The picture-reading model returned nothing for this picture.)';
  } catch (e) {
    return `(The picture could not be read: ${e?.message || e})`;
  }
}

/** A message as the storyteller model gets it: its words, plus what was attached. */
function withAttachments(m) {
  let content = m.content || '';
  if (m.image) content += `\n\n[THE AUTHOR ATTACHED A PICTURE. You cannot see it, so here is what it shows, described by an assistant that can:\n${m.seen || '(not described)'}]`;
  if (m.doc_text) content += `\n\n[THE AUTHOR ATTACHED A DOCUMENT, "${m.doc_name}":\n${m.doc_text}]`;
  return content.trim();
}

/** The next piece of a stream, or an error if none comes within ms. */
function readWithin(reader, ms) {
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The model went quiet.')), ms); });
  return Promise.race([reader.read(), late]).finally(() => clearTimeout(timer));
}

/**
 * Answer the newest message in a writing-room conversation, passing each piece
 * to emit() as it arrives, and save the answer. The author's message is
 * already saved by the time this runs.
 */
export async function writeAnswer({ chatId }, emit) {
  const d = db();
  const chat = await d.prepare('SELECT * FROM st_writer_chats WHERE id = ?1').bind(chatId).first();
  if (!chat) return null; // deleted meanwhile
  const settings = await getSettings();

  const { results: all } = await d.prepare(`SELECT id, role, content, image != '' AS has_image, seen, doc_name, doc_text
    FROM st_writer_msgs WHERE chat_id = ?1 ORDER BY id DESC LIMIT 80`).bind(chatId).all();
  // A picture sent with the newest message is looked at first.
  const newest = all[0];
  if (newest?.role === 'user' && newest.has_image && !newest.seen) {
    const img = await d.prepare('SELECT image FROM st_writer_msgs WHERE id = ?1').bind(newest.id).first();
    newest.seen = await lookAt(img.image, newest.content, settings);
    await d.prepare('UPDATE st_writer_msgs SET seen = ?2 WHERE id = ?1').bind(newest.id, newest.seen).run();
  }
  const history = [];
  let size = 0;
  for (const m of all) {
    const content = withAttachments({ ...m, image: m.has_image });
    size += content.length;
    if (size > HISTORY_CHARS && history.length) break;
    history.unshift({ role: m.role === 'user' ? 'user' : 'assistant', content });
  }
  while (history.length && history[0].role !== 'user') history.shift();
  if (!history.length || history.at(-1).role !== 'user') return null;

  const recentText = history.slice(-4).map((m) => m.content).join('\n');
  const bg = await background(recentText, settings).catch(() => '');
  const messages = [{ role: 'system', content: bg ? `${ROLE}\n\n${bg}` : ROLE }, ...history];

  let full = '';
  let usage = null;
  let note = '';
  let kept = false;
  const dec = new TextDecoder();
  try {
    for (let attempt = 1; attempt <= TRIES; attempt++) {
      if (attempt > 1) {
        await new Promise((r) => setTimeout(r, 700 * attempt));
        full = '';
        emit(RESTART);
      }
      let res;
      try {
        res = await askStream(settings.rpModel, messages, { maxTokens: ANSWER_TOKENS, temperature: 0.9, backups: settings.backupModels });
      } catch (e) {
        note = `The model's server did not answer: ${e?.message || e}`;
        continue;
      }
      const reader = res.body.getReader();
      let buffer = '';
      let failed = false;
      try {
        for (;;) {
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
            try { parsed = JSON.parse(data); } catch { continue; }
            if (parsed?.usage) usage = { ...parsed.usage, model: parsed.model };
            if (parsed?.error || parsed?.choices?.[0]?.finish_reason === 'error') failed = true;
            const piece = parsed?.choices?.[0]?.delta?.content;
            if (piece) { full += piece; emit(piece); }
          }
        }
      } catch {
        failed = true;
        reader.cancel().catch(() => {});
      }
      if (!failed && full.trim()) { note = ''; kept = true; break; }
      // Broken off: a long enough answer is kept, a short one is asked for again.
      if (full.split(/\s+/).length >= 80) { note = 'The connection to the model broke partway, so this answer may stop short.'; kept = true; break; }
      note = 'The model\'s server is having trouble and sent nothing usable back, even after three tries.';
    }
    if (note) emit((kept ? '' : RESTART) + NOTE + note);
  } finally {
    await logUsage(usage?.model || settings.rpModel, 'Writing room', usage);
  }

  const answer = full.trim();
  if (kept && answer) {
    await d.prepare("INSERT INTO st_writer_msgs (chat_id, role, content, created) VALUES (?1, 'assistant', ?2, ?3)").bind(chatId, answer, Date.now()).run();
  }
  await d.prepare('UPDATE st_writer_chats SET updated = ?2 WHERE id = ?1').bind(chatId, Date.now()).run();
  return { chat };
}
