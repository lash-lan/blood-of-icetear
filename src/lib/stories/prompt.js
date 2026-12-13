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
async function relevantLore(characterId, recentText, settings) {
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

/** Fold older lines into the running summary once the conversation runs long. */
export async function foldIfNeeded(session, settings) {
  const d = db();
  const { results: all } = await d.prepare('SELECT id, role, content FROM st_messages WHERE session_id = ?1 AND id > ?2 ORDER BY id')
    .bind(session.id, session.summarized_upto).all();
  if (all.length <= WINDOW + FOLD_AFTER) return session;
  const old = all.slice(0, all.length - WINDOW);
  const transcript = old.map((m) => `${m.role === 'user' ? 'PLAYER' : 'STORY'}: ${m.content}`).join('\n\n');
  const { text } = await askText(settings.rpModel, [
    { role: 'system', content: 'You keep the record of an ongoing role play. Rewrite the story so far as one running summary in plain past-tense prose: what happened, in order, who was met, what was learned, promises, wounds, items gained or lost, relationships changed, and where everyone is now. Keep every name. Keep it under 700 words. Write nothing but the summary.' },
    { role: 'user', content: `THE SUMMARY SO FAR\n${session.summary || '(the story has just begun)'}\n\nWHAT HAPPENED SINCE\n${transcript}` },
  ], { maxTokens: 1400, temperature: 0.3, purpose: 'Story summaries' });
  const summary = text.trim() || session.summary;
  const upto = old[old.length - 1].id;
  await d.prepare('UPDATE st_sessions SET summary = ?2, summarized_upto = ?3 WHERE id = ?1').bind(session.id, summary, upto).run();
  return { ...session, summary, summarized_upto: upto };
}

export async function buildMessages({ session, character, player, settings, begin }) {
  const d = db();
  const sheet = parse(player.sheet, {});
  const bg = parse(player.background, {});
  const { results: recent } = await d.prepare('SELECT role, content FROM st_messages WHERE session_id = ?1 AND id > ?2 ORDER BY id DESC LIMIT ?3')
    .bind(session.id, session.summarized_upto, WINDOW).all();
  recent.reverse();

  const lookFor = [bg.name, bg.description, ...recent.slice(-4).map((m) => m.content)].join(' ').slice(-3000);
  const { lore, excerpts } = await relevantLore(character.id, lookFor, settings);

  const { results: imgs } = await d.prepare("SELECT traits FROM st_images WHERE character_id = ?1 AND traits != '' ORDER BY kind = 'portrait' DESC LIMIT 2").bind(character.id).all();

  const name = character.name;
  const you = sheet.name || 'the player';

  const parts = [
    `You are the storyteller of an interactive role play set in Archavalon, the world of Blood of Icetear, a grounded dark fantasy. This is mature fiction for adults. You play ${name}, and you also play every other person, creature and force in the world. The player plays only their own character, ${you}.`,

    `THE CHARACTER FILE FOR ${name.toUpperCase()}. This is canon. Play ${name} exactly as written here: their voice, their temper, their history, their loyalties.\n───\n${character.dossier || basicsText(character)}\n───`,

    imgs.length ? `HOW ${name.toUpperCase()} LOOKS, FROM THE ARTWORK\n${imgs.map((i) => i.traits).join('\n')}` : '',

    bg.name ? `WHERE THE STORY IS SET\n${bg.name}${bg.era ? ` (${bg.era})` : ''}\n${bg.description || ''}${bg.opening ? `\nOpening scene: ${bg.opening}` : ''}` : '',

    `THE PLAYER'S CHARACTER\n${sheetText(sheet, bg)}`,

    lore.length ? `WORLD LORE THAT MAY MATTER RIGHT NOW. Use it when it fits, and never contradict it.\n${lore.map((r) => `- ${r.name} [${r.kind}]: ${loreBody(r).replace(/\n/g, ' ').slice(0, 700)}`).join('\n')}` : '',

    excerpts.length ? `PASSAGES FROM THE AUTHOR'S OWN WRITING, for tone and detail\n${excerpts.map((e) => `From "${e.title}":\n${e.text}`).join('\n\n')}` : '',

    session.summary ? `THE STORY SO FAR\n${session.summary}` : '',

    [
      'HOW TO WRITE EVERY REPLY',
      `- Write in the third person for ${name} and everyone else, and speak to the player as "you".`,
      `- IT IS ABOUT THE TWO OF YOU. Every reply is a close, personal exchange between ${you} and the one character ${you} is dealing with right now, whether that is ${name} or anyone else, such as Shaedra when ${you} is alone with her. Show how that character reacts to exactly what ${you} just said or did: their answer, their face, their eyes, their hands, how close they stand, a touch, a grip, a shove. Nobody else speaks or acts unless ${you} turns to them. When ${you} is alone with someone, no one else exists.`,
      '- Action and speech together. Show what the character does as they talk: steps closer, grips an arm, leans in, turns away. Keep speech to a few lines.',
      '- People talk like real people. Natural, direct, everyday speech in short sentences, the way a person actually talks to someone in front of them. No grand pronouncements, no proverbs, no riddles, no speeches about duty or history. A cold character is cold in plain words.',
      '- No filler. Never add lines about clocks, bells, weather, the light, sounds from outside, alarms, messengers, or what is happening elsewhere. Every sentence is about the people in the scene. Nothing new happens around them unless the player causes it.',
      '- Put spoken words, and only spoken words, in double quotation marks. Narration is never in quotation marks.',
      `- Keep it short: about ${settings.replyWords} words, never more, in no more than ${Math.max(3, Math.round(settings.replyWords / 13))} short paragraphs. Write in the past tense. Many paragraphs are a single sentence. Plain, clear words. No scenery descriptions, and do not describe how anyone looks unless they have just appeared for the first time.`,
      `- INSOLENCE IS PUNISHED. Six months after Ashwinter, the elves of the Crimson Vale hate humans. Every Ranger lost someone to the fire, and they accepted the treaty only because the Queen ordered it. They have no patience at all. Any insult, mockery, arrogance, threat, defiance, talking back or disrespect from ${you} is answered at once with violence, in the very first sentence of the reply. Vary it: a backhand, a fist to the stomach, being thrown into a wall, kicked to the ground, dragged by the collar, a blade pressed to the throat, a beating from several Rangers. No warnings first, no laughing it off, no clever comebacks instead. Whoever is nearest does it, ${name} or a Ranger. A human gets even less mercy. They stop short of killing, because a dead treaty noble means war, but nothing else holds them back. Respect, obedience and silence earn cold tolerance, never warmth.`,
      `- This is the rhythm and style to match. It is an example only. Never reuse its events or its wording:\nHannarial put the quill down and looked at you properly for the first time.\n\n“You're shaking.”\n\nShe came around the desk and stopped close, close enough that her breath clouded the air between you. Her hand settled on your shoulder and pushed you down into the chair.\n\n“Sit. Now tell me what happened. And don't lie to me.”`,
      `- Never write what ${you} says, does, thinks or feels. Describe the world, then stop and let the player act.`,
      '- Let actions have real consequences. Fights are run a few blows at a time, with the outcome in doubt. The player can be hurt, refused, lied to or beaten.',
      '- Stay true to the character file and the lore. When the player goes somewhere the lore does not cover, invent details that fit the world, but never overturn canon.',
      '- Stay inside the story. No notes, no disclaimers, no questions about what the player wants out of character, no lists of options unless a character in the story offers them.',
    ].join('\n'),
  ].filter(Boolean);

  const messages = [{ role: 'system', content: parts.join('\n\n') }];
  for (const m of recent) messages.push({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content });

  if (begin) {
    messages.push({
      role: 'user',
      content: `(Begin the story${bg.opening ? `, in this situation: ${bg.opening}` : ''}. Write in the past tense. Start with ${you}, speaking to the player as "you": one or two sentences on where you were. Then bring one character face to face with ${you}, and stop the moment they speak to ${you} or demand something. Do not follow any other character around, and do not describe the camp or the morning at length.)`,
    });
  } else if (messages[messages.length - 1].role !== 'user') {
    messages.push({ role: 'user', content: '(Continue the scene.)' });
  }

  // Small models follow rules best when the rules sit right beside the newest
  // line, so the most important ones ride along with it every turn. Only the
  // copy sent to the model carries this; the saved conversation does not.
  const last = messages[messages.length - 1];
  last.content += `\n\n[Storyteller rules for this reply: You write only the world and the other characters. Never write a single word, action, thought or feeling for ${you}, not even a short reply. Stop as soon as it is ${you}'s turn to speak or act. About ${settings.replyWords} words, at most ${Math.max(3, Math.round(settings.replyWords / 13))} short paragraphs, past tense. Do not re-describe how anyone looks. If you mention a feature, it must match the character file and lore. Write only the exchange between ${you} and the character ${you} is dealing with: their words and actions toward ${you}. Natural, everyday speech. No lines about clocks, bells, alarms, weather or anything happening elsewhere. Quotation marks only for spoken words. Before writing, judge ${you}'s last line: if it was insulting, arrogant, threatening, defiant, talking back or disrespectful in any way, the first sentence of your reply is a physical blow from whoever is nearest. End on that character's words or action aimed at ${you}. No out-of-character text, no "(What will you do?)".]`;
  return { messages, loreUsed: lore.map((r) => r.name) };
}
