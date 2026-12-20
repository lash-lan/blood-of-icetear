// The art room's helpers, all of them language models rather than painters:
//
//   writePrompt   turns a rough idea into the kind of prompt Seedream follows
//   lookOver      compares a finished picture with what was asked for
//   describeLook  describes a saved character from their picture
//
// Seedream's own guide says it follows short, precise sentences better than
// long piles of description, so the writer is told to be exact, not lengthy.

import { db, parse } from './db.js';
import { askJSON, askText } from './llm.js';
import { relevantLore } from './prompt.js';
import { loreBody } from './extract.js';

// Roughly what one call costs, in US dollars, for the labels on the page.
export const HELP_COST = { write: 0.0025, check: 0.005 };
const WAIT_MS = 90_000;

// Plain punctuation, the way the author likes it, and no wrapping.
const plain = (t) => String(t ?? '').replace(/```[a-z]*\n?|```/gi, '').replace(/\s*[—–]\s*/g, ', ').replace(/\s*;\s*/g, ', ').trim();

const names = (name) => String(name || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((w) => w.length > 3);
const mentions = (text, name) => {
  const words = new Set(names(text));
  return names(name).some((w) => words.has(w));
};

/** What the character files already say about how someone looks. */
export async function knownLook(name) {
  const { results } = await db().prepare('SELECT name, basics, dossier FROM st_characters').all();
  const c = results.find((r) => names(r.name)[0] && names(r.name)[0] === names(name)[0]);
  if (!c) return '';
  const part = /(?:^|\n)APPEARANCE\s*\n([\s\S]*?)(?=\n\s*\n[A-Z][A-Z ,']{3,}\n|$)/.exec(c.dossier || '')?.[1];
  return (part || parse(c.basics, {}).appearance || '').trim().slice(0, 1500);
}

// ---- 1. the prompt writer ---------------------------------------------------

const RULES = `You write prompts for Seedream 5.5, an image model, for the author of Blood of Icetear, a grim dark fantasy for adults. You get the author's rough idea, and you turn it into the prompt that gives the most accurate picture of it.

This is painted fantasy art. Battle, blood, gore, horror and nude adults can be part of it. Keep everything the author asks for, do not soften it, do not add warnings, and do not add gore or nudity they did not ask for. One limit: never anything nude or sexual with someone who is, or looks, under 18. If that is what is asked, answer with the single word REFUSED.

How Seedream reads a prompt:
- It follows short, exact, natural sentences. Piled-up adjectives and long lists make it drop details or blend them together.
- It is poor at "no", "not" and "without". Say what is there instead: "a bare stone floor", "both hands empty".
- It does not know names. Never use the name of a person, place or people. Say what they look like.
- It paints one frozen instant. Choose that instant and describe it physically.`;

const SCENE = `${RULES}

Write one new scene, in 90 to 160 words, covering in this order:
1. Open with the action itself, in one strong sentence. Then who is in it and how many of them, and what each body is doing: stance, which hand holds what, where the weapon is and what it touches, where they are looking. If something is cut, broken, thrown or falling, say exactly what state each part is in at that instant and where it is, for example "the head is completely separate, in the air, with a clear gap above the neck".
2. Where each of them is in the frame, left or right, near or far, and how close and how high the camera is. Make it suit the shape of the picture.
3. The place, the weather, and one hard light source with its direction.
4. A simple background, with anything extra small and far away.

Keep every detail the author gave. Where they left a gap, choose the plainest thing that fits. Do not invent extra people, weapons, objects, magic or symbols. Check that it is physically possible: everyone has two hands, and a blade has one path.

A character with a picture: call them "the woman in picture 1", or man or creature, with the right number. Say once that their face, hair, clothes, armour and weapons are the same as in that picture, except for anything the author changes, and that the pose, place and light are new. Do not describe their outfit again in detail. Two or three of their most recognisable features are enough.
A character without a picture: describe them in one sentence, from the notes if there are any.
Any other picture is a reference: say by number what is taken from it.`;

const CHANGE = `${RULES}

The author is changing picture 1, which already exists. Write the instruction for the change, in 30 to 90 words. Say exactly what changes, where it is in the picture, and what it looks like afterwards. Then say that everything else in picture 1 stays exactly the same, naming the main things that must not move: the people, their faces and poses, the clothes, the background, the light, the colours and the painting style, leaving out whatever is being changed. Any other picture is a reference: say by number what is taken from it. Do not suggest changes the author did not ask for.`;

const ANSWER = 'Answer with the prompt only, as plain text. No title, no list, no quotation marks around it, no notes, no dashes and no semicolons.';

// Some models answer an idea they dislike with an apology instead of a prompt.
const APOLOGY = /^(i['’]?m sorry|i am sorry|sorry|i can(no|['’])t|i cannot|i['’]?m (unable|not able)|i won['’]?t|as an ai|unfortunately)/i;

/**
 * Write the prompt for an idea.
 * people: [{ n, name, look }], the saved characters among the pictures.
 * others: [{ n, url }], the rest of the pictures, shown to the model if it can see.
 */
export async function writePrompt({ idea, people, others, changing, look, shape }, settings) {
  const notes = [];
  const { results: chars } = await db().prepare('SELECT name FROM st_characters').all();
  const saved = (name) => people.some((p) => names(p.name)[0] === names(name)[0]);
  for (const c of chars) {
    if (saved(c.name) || !mentions(idea, names(c.name)[0] || '')) continue;
    const seen = await knownLook(c.name);
    if (seen) notes.push(`${c.name}: ${seen}`);
  }
  const { lore } = await relevantLore(0, idea, { ...settings, loreEntries: 12, loreExcerpts: 0 });
  for (const r of lore) {
    if (notes.length >= 6) break;
    if (!saved(r.name) && mentions(idea, r.name) && !notes.some((n) => n.startsWith(r.name))) notes.push(`${r.name} (${r.kind}): ${loreBody(r).replace(/\s+/g, ' ').slice(0, 600)}`);
  }
  const words = [
    `THE AUTHOR'S IDEA\n${idea}`,
    changing ? '' : `THE SHAPE OF THE PICTURE\n${shape}`,
    people.length ? `CHARACTERS WITH A PICTURE\n${people.map((p) => `Picture ${p.n} is ${p.name}. ${p.look}`).join('\n')}` : '',
    others.length ? `OTHER PICTURES THE AUTHOR ATTACHED\n${others.map((o) => `Picture ${o.n}${changing && o.n === 1 ? ', the one being changed' : ''}`).join('\n')}` : '',
    notes.length ? `NOTES FROM THE AUTHOR'S WORLD, for how people and places look. Use only what the idea needs.\n${notes.join('\n')}` : '',
    look ? 'The painting style, colours and finish are added after your prompt, so leave them out.' : changing ? '' : 'Mention a painting style only if the author asked for one.',
    ANSWER,
  ].filter(Boolean).join('\n\n');
  const system = { role: 'system', content: changing ? CHANGE : SCENE };
  const shown = others.filter((o) => o.url);
  const content = shown.length
    ? [{ type: 'text', text: words }, ...shown.flatMap((o) => [{ type: 'text', text: `Picture ${o.n}:` }, { type: 'image_url', image_url: { url: o.url } }])]
    : words;

  let text = '';
  let why = '';
  try {
    ({ text } = await askText(settings.visionModel, [system, { role: 'user', content }], { maxTokens: 4000, temperature: 0.5, purpose: 'Art room, writing a prompt', timeoutMs: WAIT_MS, effort: 'low' }));
  } catch (e) { why = e?.message || String(e); }
  text = plain(text);
  // Too dark for that model, or it is down: the storyteller model writes it
  // instead. It cannot see pictures, but it does not turn scenes away.
  if (!text || APOLOGY.test(text)) {
    try {
      ({ text } = await askText(settings.rpModel, [system, { role: 'user', content: words }], { maxTokens: 700, temperature: 0.5, purpose: 'Art room, writing a prompt', timeoutMs: WAIT_MS, backups: settings.backupModels }));
    } catch (e) { why = e?.message || String(e); }
    text = plain(text);
  }
  if (/^\W*REFUSED\b/i.test(text)) return { refused: true };
  if (!text || APOLOGY.test(text)) throw new Error(`The prompt writer did not answer${why ? ` (${why.slice(0, 160)})` : ''}. Try again, or paint with your own words.`);
  return { prompt: text.replace(/^["“]([\s\S]*)["”]$/, '$1').trim() };
}

// ---- 2. what Seedream is finally given --------------------------------------

/** The words for the painter: the prompt, plus who is who if it does not already say. */
export function finalWords({ prompt, people, changing, look }) {
  const says = (n) => new RegExp(`\\bpicture ${n}\\b`, 'i').test(prompt);
  const who = people.filter((p) => !says(p.n)).map((p) => (changing
    ? `Picture ${p.n} is a portrait of ${p.name}, for reference. Use it only to get that character's face, hair, clothes, armour and weapons right.`
    : `${p.name} is the character in picture ${p.n}. Keep their face, hair, build, clothes, armour and weapons the same as in picture ${p.n} unless told otherwise.`));
  if (who.length && !changing) who.push(`${people.length === 1 ? `Picture ${people[0].n} only shows what the character looks like.` : `Pictures ${people.map((p) => p.n).join(', ')} only show what the characters look like.`} Use a new pose, a new place and new light.`);
  return [who.join(' '), prompt, look].filter(Boolean).join('\n\n');
}

/** One mistake to correct. n is the picture of the character who did not look like themself. */
export const fixLine = (p, n) => (n ? `${p.fix} Match the face, hair, clothes, armour and weapon of the character in picture ${n}.` : p.fix);

/** The words for a correction, from the mistakes that were ticked. */
export function fixWords(fixes) {
  return `Correct only ${fixes.length === 1 ? 'this' : 'these'} in picture 1:\n${fixes.map((f, i) => `${i + 1}. ${f}`).join('\n')}\nKeep everything else in picture 1 exactly as it is: the same people, faces, poses, clothes, background, light, colours and brushwork.`;
}

// ---- 3. the picture checker -------------------------------------------------

const CHECKER = `You check paintings made by an image model, for the author of Blood of Icetear, a grim dark fantasy for adults. You get what the author asked for, the words the painter was given, and the pictures. Find the real mistakes in THE RESULT, so they can be corrected.

First fill in "seen". Split the request into its separate claims, at most ten, the important ones first, and for each write what THE RESULT really shows at that spot, as if you had never read the request. Be exact about what touches what: whether two things are joined, touching, or have a clear gap with background showing between them, which hand holds what, and where a blade begins and ends. Then look at every hand, limb, face and weapon the same way. Only then list the mistakes. These are mistakes:
- Something asked for is missing, or is different: a person, an action, a wound, a weapon, the place, the weather, how many there are. If a head should be cut off and it is still joined to the neck, that is a mistake.
- Bodies and objects that cannot be: extra, missing or melted fingers, an extra arm, a hand that is not holding what it should, a bent or doubled blade, a weapon passing through something it should not.
- A character who does not match their own picture: the face, hair, ears, armour, clothes or weapon, unless the author or the painter's words asked for it to be different.
- If a picture from before the change is given: something that changed although nobody asked for it.

These are not mistakes: your own taste, the painting style, how violent or how naked it is, things the author never mentioned, tiny things nobody would notice, and anything you are unsure about. When both the author's request and the painter's words are given, the author's request is what counts. The painter's words add details the author never chose, such as which side someone stands on, their pose, what an enemy wears or what is in the background. Leave a difference there out of the list, unless it makes the request itself come out wrong. Never remark on violence or nudity. Only report what you can point to in THE RESULT. If it is right, return an empty list. Put the most important first, five at most, and never the same thing twice.

Return JSON only:
{"seen": ["claim: what is really there"], "problems": [{"what": "...", "fix": "...", "likeness": ""}], "good": "..."}
- what: one short sentence for the author, in everyday words, saying what is wrong and where.
- fix: one instruction for the painter, saying what should be there instead and where in the picture. The painter sees only THE RESULT, and knows no names and no picture numbers, so point to people by what can be seen in it, such as "the woman with the sword on the right". Keep all that is wrong with one character's looks together in one problem.
- likeness: the character's name if this is about them not matching their own picture, otherwise empty.
- good: one short sentence for the author about what came out as asked.
Write without dashes or semicolons.`;

/**
 * Look a finished picture over.
 * people: [{ n, name, look, url }], before: the picture it was changed from.
 */
export async function lookOver({ result, before, people, idea, prompt }, settings) {
  const image = (url) => ({ type: 'image_url', image_url: { url } });
  const content = [
    { type: 'text', text: `WHAT THE AUTHOR ASKED FOR\n${idea || prompt}${idea && idea !== prompt ? `\n\nTHE WORDS THE PAINTER WAS GIVEN\n${prompt}` : ''}` },
    ...people.flatMap((p) => [{ type: 'text', text: `${p.name.toUpperCase()}, as they should look (picture ${p.n}). ${p.look}` }, image(p.url)]),
    ...(before ? [{ type: 'text', text: 'BEFORE THE CHANGE (picture 1):' }, image(before)] : []),
    { type: 'text', text: 'THE RESULT, the picture to check:' }, image(result),
  ];
  const { data } = await askJSON(settings.visionModel, [{ role: 'system', content: CHECKER }, { role: 'user', content }],
    { maxTokens: 6000, temperature: 0.1, purpose: 'Art room, checking a picture', timeoutMs: WAIT_MS });
  const unnumbered = (t) => t.replace(/,? ?\(?\b(?:(?:as|shown|seen) )?(?:in|from|of) picture \d+\)?/gi, '');
  // likeness becomes the number of the saved character, or 0.
  const who = (name) => (name ? people.find((p) => mentions(p.name, String(name)))?.id ?? 0 : 0);
  const problems = (Array.isArray(data?.problems) ? data.problems : [])
    .map((p) => ({ what: unnumbered(plain(p?.what)).slice(0, 300), fix: unnumbered(plain(p?.fix || p?.what)).slice(0, 500), likeness: who(p?.likeness) }))
    .filter((p) => p.what).slice(0, 5);
  return { problems, good: plain(data?.good).slice(0, 300) };
}

// ---- 4. describing a saved character ----------------------------------------

const DESCRIBE = `Describe the character in this picture so that a painter could paint the same person again. Write one paragraph of 60 to 100 words.
Start with what they are, saying "adult" if they are grown up, or "child" if they look under 18, for example "An adult elven woman". Then cover build, skin, face, hair, eyes, ears, scars and marks, then the clothes, armour and weapons, with their materials and exact colours.
Leave out the pose, the expression, the background and the painting style. Describe only what can be seen. The author's notes, if given, can settle what is hard to make out, such as the colour of the eyes, but where they disagree the picture is right.
Plain text only, without dashes or semicolons.`;

export async function describeLook(url, name, settings) {
  const notes = await knownLook(name).catch(() => '');
  const { text } = await askText(settings.visionModel, [
    { role: 'system', content: DESCRIBE },
    { role: 'user', content: [{ type: 'text', text: notes ? `THE AUTHOR'S NOTES\n${notes}` : 'There are no notes.' }, { type: 'image_url', image_url: { url } }] },
  ], { maxTokens: 4000, temperature: 0.2, purpose: 'Art room, describing a character', timeoutMs: WAIT_MS, effort: 'low' });
  const said = plain(text);
  if (!said || APOLOGY.test(said)) throw new Error('The picture reader did not describe this one.');
  return said.slice(0, 1200);
}
