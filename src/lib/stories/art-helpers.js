// The art room's helpers, all of them language models rather than painters:
//
//   writePrompt   turns a rough idea into the kind of prompt Seedream follows
//   lookOver      compares a finished picture with what was asked for
//   describeLook  describes a saved character from their picture
//   writePhoto    writes the prompt for a character asked for in a story
//
// The rules below come from ByteDance's guide to Seedream 5.5 and from people
// who use it every day: say what kind of picture it is first, then who, where,
// the light, the camera and the materials, each in its own plain sentence.
// Whatever is left out, the model makes up. Past about 600 words it starts to
// drop things.

import { db, parse } from './db.js';
import { askJSON, askText } from './llm.js';
import { relevantLore } from './prompt.js';
import { loreBody } from './extract.js';

// Roughly what one call costs, in US dollars, for the labels on the page.
export const HELP_COST = { write: 0.004, check: 0.005 };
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

const READS = `How Seedream reads a prompt:
- It reads it as a brief, in plain full sentences, and gives the most weight to what comes first. Lists of keywords and praise such as "epic", "stunning", "masterpiece" or "8K" give it nothing to paint.
- Whatever you leave out, it makes up. So decide everything that matters: the light, the camera, the materials, what each hand is doing.
- Every phrase must be something a painter can put on the canvas. Turn a mood into what causes it: cruel becomes "lips pressed thin, chin raised, eyes half closed", moody becomes "one torch, black shadows, wet stone".
- It does not know names. Never use the name of a person, place or people. Say what they look like.
- It paints one frozen instant. Give each body one action, in calm physical words: where the weight is, what each hand holds, where the weapon starts and ends. Wild words such as "explosive", "whirling" or "flying everywhere" make it throw weapons and limbs about.
- Say what is there rather than what is not: "both hands empty", "a bare stone floor".
- Every sentence has to earn its place. Say each thing once.`;

const RULES = `You write prompts for Seedream 5.5, an image model, for the author of Blood of Icetear, a grim dark fantasy for adults. You get the author's rough idea, and you turn it into the prompt that gives the most accurate and most detailed picture of it.

This is painted fantasy art. Battle, blood, gore, horror and nude adults can be part of it. Keep everything the author asks for, do not soften it, do not add warnings, and do not add gore or nudity they did not ask for. One limit: never anything nude or sexual with someone who is, or looks, under 18. If that is what is asked, answer with the single word REFUSED.

${READS}`;

// The author's own rules for how the Red Rangers look, December 2026. Given to
// the prompt writers whenever the Rangers come up.
const RANGERS = `HOW THE RED RANGERS LOOK, the author's own rules, for anyone in the picture who is a Red Ranger. Whatever the author or the request says about someone comes first.
- The Red Rangers are elven women. Every one of them is hardened and strong, and also slender and beautiful because she is an elf: long lean muscle on a slim frame, toned arms, shoulders and legs, a fine elven face and a hard, steady look. Strong like a runner or a dancer, never bulky.
- Elves do not show their age. Even a very old Ranger looks young, or at most in a youthful early middle age, about forty at the very most, and she is always beautiful, never wrinkled, stooped or frail.
- What they wear, except for the leaders and the wardens: light and open, cut for speed, because moving fast is their greatest advantage. Arms and shoulders bare. Below a short skirt of leather strips or short fitted leather shorts, the thighs and legs are bare down to soft boots or shin guards, never covered by trousers, breeches or leggings. Fitted crimson and dark leather, with light armour only where it guards the most, such as the chest, forearms, hips and shins. Fighting gear, practical and athletic.
- The leaders and the wardens wear fuller armour that covers more of them. The leaders are the Captain, the High Warden, the Vice Captain and the Blade, Bow and Shadow Captains. The wardens serve under the High Warden.
- Someone with a picture keeps the clothes in her picture, unless the author or the request changes them.`;
const RANGERS_HERE = /\brangers?\b|\bthe reds\b/i;

// The same rules for the painter, when the words name the Red Rangers, which
// is what happens when the author paints with their own words.
export function rangerNote(words, pictures) {
  if (!/\bred rangers?\b/i.test(words)) return '';
  return `\n\nWherever these words say Red Ranger, it means a slender, beautiful elven woman with long lean muscle, toned arms and legs and a hard, steady look, young looking whatever her age. Unless the words above say otherwise, she wears light, open fighting gear cut for speed: bare arms and shoulders, a short skirt of leather strips or short fitted leather shorts with the thighs and legs bare down to soft boots or shin guards, no trousers or leggings, fitted crimson and dark leather, and light armour on the chest and forearms. A leader or a warden of the Red Rangers wears fuller armour instead.${pictures ? ' Anyone shown in a picture keeps the clothes from that picture.' : ''}`;
}

const WITH_PICTURE = `A character with a picture: the first time, call them "the woman in picture 1", or man or creature, with the right number. Say once that their face, hair, build, clothes, armour and weapons are exactly those of that picture, except for anything the author changes, and that they are lit by the light of this scene. The picture already shows how they look, and a second description would compete with it, so name only two of their most recognisable features and put your words into the pose, the expression, the place and what the scene does to their clothes and hair.`;

const SCENE = `${RULES}

Write one new picture, in 180 to 260 words and never more than 300, as four or five short paragraphs, in this order:
1. One sentence on what kind of picture this is, how it is laid out and what is happening, made to suit its shape. For example: "A wide battle painting seen from knee height, a swordswoman on the left cutting the head from a dead soldier on the right."
2. The people, the most important first, and how many there are. For each: what they are, build, face and expression, hair, then the stance, what each hand is doing, the weapon and what it touches, and where they are looking. Then what they wear, piece by piece. If something is cut, broken, thrown or falling, say exactly what state each part is in at that instant and where it is, for example "the head is completely separate, in the air, with a clear gap above the neck".
3. The place: the ground under their feet, what stands behind them, the weather and what it does to them, such as snow caught in hair or mud on boots. Keep the background simple and further away. Then the light: what it comes from, which side, hard or soft, warm or cold, and where it falls on the faces and the metal. Their feet touch the ground and cast shadows on it.
4. The camera: how high, how far away, the lens, such as 35mm for a wide scene, 50mm for a whole figure or 85mm for a face, where each person stands in the frame and what is cut off by its edges, if anything.
5. The surfaces: name the four to six materials that matter most here and how each one looks close up, for example "the steel is dull with fine scratches along the edge", "the cloak is heavy wool with a frayed hem", "her skin shows pores and fine lines". Say which parts are sharpest, usually the faces and hands.
End with one short line of what to leave out, at most five things that could really creep in, such as "No text, no extra people, no extra weapons."

If the idea is a portrait or a character design, with nothing happening: a plain standing pose unless the author gave one, both hands visible, the whole figure from the top of the head to the soles inside the frame for a full body, and a plain background. Give most of the words to the person, from head to foot, each part with its material, its exact colour and its smaller pieces, such as buckles, stitching, straps and engraving. If skin has a colour or a tint, say that it is the same on the face, neck, arms and legs, and looks like living skin.

Keep every detail the author gave. Fill the gaps only with what things look like up close and around them: wear, stitching, folds, weather, expression, the ground. Do not add people, weapons, wounds, jewellery, magic, symbols or events that the author and the notes do not mention. If nobody mentioned a weapon, there is no weapon in the picture. Check that it is physically possible: everyone has two hands, and a blade has one path.

${WITH_PICTURE}
A character without a picture: describe them fully, from the notes if there are any.
Any other picture is a reference: say by number what is taken from it, and only that.`;

const CHANGE = `${RULES}

The author is changing picture 1, which already exists. Write the instruction for the change, in 60 to 180 words:
1. Start with "Using picture 1, change only" and then what changes, from what to what. Point to it by how it looks and where it is. Take the changes one at a time, each in its own sentence, and for each say what it looks like afterwards in detail: the material, the exact colour, the size, the smaller pieces, how it is fastened, and how the light of the picture falls on it. Where something is taken away, say what is there instead. If skin changes, say that it is the same on every part that shows and still looks like living skin, with pores and natural shadow.
2. Then the list of what stays: "Keep" and the things that must not move, named one by one as they are in this picture: the face and expression, the hair, the pose, the hands, each piece of clothing and armour that does not change, the weapon, the background, the framing, the light, the colours and the brushwork. Leave out whatever is being changed. End it with "exactly as in picture 1, just as sharp and detailed".
Any other picture is a reference: say by number what is taken from it. Do not suggest changes the author did not ask for.`;

// A short plan first. Writing down what has to be in the picture makes the
// prompt leave less of it out. Only what follows the last PROMPT is used.
const ANSWER = `First write PLAN on its own line, and under it, in under 70 words: every separate thing the author asked for, and any that seem to clash, with how you settle it. Then write PROMPT on its own line, and under it the prompt, as plain text. No headings inside it, no lists, no numbers in front of paragraphs, no quotation marks around it, no notes after it, no dashes and no semicolons.`;
const afterPlan = (t) => t.split(/^[\s*#]*PROMPT[\s*:]*$/m).at(-1).replace(/^[\s*#]*PROMPT\s*\**:\s*\**/i, '').trim();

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
    RANGERS_HERE.test([idea, ...notes, ...people.map((p) => p.look)].join('\n')) ? RANGERS : '',
    look ? 'The painting style and the colours of the whole picture are added after your prompt, so leave those out. The colours of people and things still belong in it.' : changing ? '' : 'Mention a painting style only if the author asked for one.',
    ANSWER,
  ].filter(Boolean).join('\n\n');
  const system = { role: 'system', content: changing ? CHANGE : SCENE };
  const shown = others.filter((o) => o.url);
  const content = shown.length
    ? [{ type: 'text', text: words }, ...shown.flatMap((o) => [{ type: 'text', text: `Picture ${o.n}:` }, { type: 'image_url', image_url: { url: o.url } }])]
    : words;

  return finish(system, words, content, settings, 'Art room, writing a prompt');
}

/** Ask for a prompt. words is the request without its pictures, for a model that cannot see. */
async function finish(system, words, content, settings, purpose) {
  let text = '';
  let why = '';
  try {
    ({ text } = await askText(settings.visionModel, [system, { role: 'user', content }], { maxTokens: 4000, temperature: 0.5, purpose, timeoutMs: WAIT_MS, effort: 'low' }));
  } catch (e) { why = e?.message || String(e); }
  text = plain(afterPlan(text));
  // Too dark for that model, or it is down: the storyteller model writes it
  // instead. It cannot see pictures, but it does not turn scenes away.
  if (!text || APOLOGY.test(text)) {
    try {
      ({ text } = await askText(settings.rpModel, [system, { role: 'user', content: words }], { maxTokens: 1200, temperature: 0.5, purpose, timeoutMs: WAIT_MS, backups: settings.backupModels }));
    } catch (e) { why = e?.message || String(e); }
    text = plain(afterPlan(text));
  }
  if (/^\W*REFUSED\b/i.test(text)) return { refused: true };
  if (!text || APOLOGY.test(text)) throw new Error(`The prompt writer did not answer${why ? ` (${why.slice(0, 160)})` : ''}. Try again, or paint with your own words.`);
  return { prompt: text.replace(/^["“]([\s\S]*)["”]$/, '$1').trim() };
}

// A character asked for in the middle of a story, "[photo of Hannarial]".
const PHOTO = `You write prompts for Seedream 5.5, an image model, for the author of Blood of Icetear, a grim dark fantasy for adults. The author is in the middle of playing out a story, and has asked to see someone in it. You get the request, where the story stands and what is known about that person, and you write the prompt for one painted picture of them, as they are at this point in the story.

This is a character portrait. Everyone in it is fully dressed, and nothing in it is sexual, whatever the story has been about.

${READS}

Write one picture, in 150 to 230 words and never more than 280, as four short paragraphs, in this order:
1. One sentence on what kind of picture this is, how much of the person it shows and what they are doing. For example: "An upright character portrait of an elven woman from the knees up, standing in a torchlit stone hall with her arms crossed." Show them from the knees up unless the request asks for the face, the whole body or something else.
2. The person: the expression, where they are looking, the stance, what each hand is doing, what they wear and carry, and what the story has left on them, such as mud, snow or blood. Their whole face is clear and turned towards us or nearly so, unless the request says otherwise.
3. The place: the ground or floor, what stands behind them, the weather. Simple, and further away than they are. Then the light: what it comes from, which side, hard or soft, warm or cold, and where it falls on the face.
4. The camera: eye level, how far away, 85mm for a face or 50mm for a figure, with the whole head inside the frame and space above it. Then the four or five materials that matter most here and how each looks close up. The face is the sharpest part.
End with one short line of what to leave out, at most five things that could really creep in, such as "No text, no extra people, no extra weapons."

What to take from where:
- The request counts most. Whatever it says about the pose, the clothes, the place or the mood is followed to the letter.
- Face, hair, eyes, ears, build and skin come from their picture or the notes, and never change.
- The story decides the moment: where they are, the weather, the hour, what they are wearing if it says so, and how they feel towards the player. Use only what is true at the very end of it. What has been taken off, washed off, healed or left behind since is gone.
- If the story does not say what they wear, they wear what their picture or the notes show. Without either, they wear what fits their work and the group they belong to, with that group's colours clearly showing, such as crimson leather for a Red Ranger.
- Elves do not show their age. Even a very old elf looks young, or at most in a youthful early middle age, and beautiful. Silver or white hair on an elf is only a colour, never a sign of age.
- Only the people who were asked for are in the picture. The player's character is not in it unless they were asked for.
- Where neither the story nor the notes say something, choose the plain answer, not a striking one. Do not add wounds, jewellery, magic, symbols, animals or weapons that nobody mentioned.

${WITH_PICTURE}
A character without a picture: describe them fully, from the story and the notes.`;

// Left to itself, the writer turns every silver haired elf into an old woman.
const LOOKS_OLD = /\b(?:elderly|aged|ageing|aging|wrinkl\w*|wizened|crone|hag|weathered|lined face|grey with age|looks? old|old(?:er)? (?:wo)?man|old(?:er)? elf)\b/i;
// Said to be very old, in the request or in how they look. Not in the story
// lines, which talk of ancient trees and centuries of war.
const SAID_OLD = /\b(?:oldest|ancient|centuries|(?:hundreds?|thousands?) (?:of )?years|very old)\b/i;
const YOUTH = 'Their age: nobody has said they look old. If they are an elf, the prompt says they are a beautiful young adult who looks about twenty five, with smooth skin without lines.';
const OLD_ELF = 'Their age: they are said to be old. If they are an elf, the prompt still makes them beautiful and young looking, in a youthful early middle age, about forty at the very most, with smooth skin and at most faint lines beside the eyes.';

/**
 * Write the prompt for someone asked for in a story.
 * people: [{ n, name, look, story }], n is 0 for someone without a picture.
 */
export async function writePhoto({ ask, people, scene, recent, summary, world, player, shape }, settings) {
  const about = (p) => [`${p.name}${p.n ? `, shown in picture ${p.n}` : ', no picture'}`, p.look && `How they look: ${p.look}`, p.story && `In the story: ${p.story}`,
    !p.n && (LOOKS_OLD.test(`${p.look}\n${p.story}\n${ask}`) || SAID_OLD.test(`${p.look}\n${ask}`) ? OLD_ELF : YOUTH)].filter(Boolean).join('\n');
  const rangers = RANGERS_HERE.test([ask, ...people.map((p) => `${p.look}\n${p.story}`), world, summary, recent, scene].join('\n'));
  const words = [
    `THE REQUEST\n${ask}`,
    `THE SHAPE OF THE PICTURE\n${shape}`,
    `WHO IT IS OF\n${people.map(about).join('\n\n')}`,
    world ? `NOTES ABOUT THE GROUPS AND PLACES IN THIS STORY, for clothes, colours and surroundings\n${world}` : '',
    rangers ? RANGERS : '',
    summary ? `THE STORY BEFORE, IN SHORT. All of it is in the past\n${summary}` : '',
    recent ? `THE STORY JUST NOW, oldest first. The picture shows the moment at its end\n${recent}` : '',
    scene ? `THE SCENE RIGHT NOW\n${scene}` : '',
    `${player} is the player's character.`,
    'The painting style and the colours of the whole picture are added after your prompt, so leave those out. The colours of people and things still belong in it.',
    ANSWER,
  ].filter(Boolean).join('\n\n');
  return finish({ role: 'system', content: PHOTO }, words, words, settings, 'Story photos, writing a prompt');
}

// ---- 2. what Seedream is finally given --------------------------------------

/**
 * The words for the painter: the prompt, plus who is who if it does not
 * already say. Seedream's own guide numbers the pictures "image 1" and so on.
 */
export function finalWords({ prompt, people, changing, look }) {
  const says = (n) => new RegExp(`\\bpicture ${n}\\b`, 'i').test(prompt);
  const who = people.filter((p) => !says(p.n)).map((p) => (changing
    ? `Picture ${p.n} is a portrait of ${p.name}, for reference. Use it only to get that character's face, hair, clothes, armour and weapons right.`
    : `${p.name} is the character in picture ${p.n}. Keep their face, hair, build, clothes, armour and weapons the same as in picture ${p.n} unless told otherwise.`));
  if (who.length && !changing) who.push(`${people.length === 1 ? `Picture ${people[0].n} only shows what the character looks like.` : `Pictures ${people.map((p) => p.n).join(', ')} only show what the characters look like.`} Use a new pose, a new place and new light.`);
  return [who.join(' '), prompt, look].filter(Boolean).join('\n\n').replace(/\bpicture (\d{1,2})\b/gi, 'image $1').replace(/\bpictures (?=\d)/gi, 'images ');
}

/** One mistake to correct. n is the picture of the character who did not look like themself. */
export const fixLine = (p, n) => (n ? `${p.fix} Match the face, hair, clothes, armour and weapon of the character in picture ${n}.` : p.fix);

// Half of a good correction is the list of what has to stay. Anything the
// correction itself is about has to be left out of it, or the two fight.
const STAYS = [
  ['the faces and expressions', /\b(fac(e|es|ial)|eyes?|ears?|mouth|lips|teeth|nose|expression|likeness)\b/i],
  ['the hair', /\b(hair|braids?|beard|fringe)\b/i],
  ['the poses', /\b(pos(e|es|ing)|stance|stand(s|ing)?|sit(s|ting)?|kneel\w*|lean\w*|turn(s|ed|ing)?|rais\w*|bend\w*|bent)\b/i],
  ['the hands', /\b(hands?|fingers?|thumbs?|grip\w*|hold\w*)\b/i],
  ['the clothes and armour', /\b(cloth\w*|armou?r\w*|cloak|cape|boots?|gloves?|gauntlets?|belts?|pauldrons?|cuirass|shoulders?|sleeves?|skirt|dress|corset|shorts|trousers|helmet|circlet|crown|leather|strap\w*)\b/i],
  ['the weapons', /\b(weapons?|swords?|blades?|daggers?|kni(fe|ves)|axes?|bows?|spears?|hilts?|shields?)\b/i],
  ['the skin', /\b(skin|tint|tattoos?|scars?|wounds?)\b/i],
  ['the background', /\b(background|sky|snow|rain|trees?|walls?|ground|floor|scenery)\b/i],
  ['the light and the colours', /\b(lights?|lighting|lighter|lit|shadows?|darker|brighter|colou?rs?|tint\w*|glow\w*)\b/i],
];

/** The words for a correction, from the mistakes that were ticked. */
export function fixWords(fixes) {
  const all = fixes.join(' ');
  const stays = [...STAYS.filter(([, about]) => !about.test(all)).map(([thing]) => thing), 'the framing', 'the brushwork'];
  return `Using picture 1, change only ${fixes.length === 1 ? 'this' : 'these things'}:\n${fixes.map((f, i) => (fixes.length === 1 ? f : `${i + 1}. ${f}`)).join('\n')}\nKeep ${stays.slice(0, -1).join(', ')} and ${stays.at(-1)} exactly as in picture 1, just as sharp and detailed. Nothing else changes.`;
}

/** Added while painting, when the author circled a spot on the picture. */
export const CIRCLED = 'The bright green line drawn on picture 1 shows the spot to change. Change only what is inside it. The line itself is only a marker: remove it completely and paint what belongs underneath it.';

/** The words for painting the same picture again with finer detail. */
export const DETAIL = `Using picture 1, paint the same picture again with much finer detail. Keep the composition, the framing, the people, their faces, expressions, hair, poses, hands, clothes, armour, weapons, background, light and colours exactly as in picture 1, in the same painting style.
Only the surfaces gain detail. Skin shows pores, fine lines and soft uneven colour. Hair separates into strands. Cloth shows its weave, seams and folds. Leather shows grain, creases and stitching. Metal shows small scratches, dents and worn edges. Stone and wood show grain and chips. Faces, hands and weapons are the sharpest, and the distance stays softer.
Add no new objects, ornaments, marks or wounds. Skin stays matte and natural, never smooth plastic.`;

// ---- 3. the picture checker -------------------------------------------------

const CHECKER = `You check paintings made by an image model, for the author of Blood of Icetear, a grim dark fantasy for adults. You get what the author asked for, the words the painter was given, and the pictures. Find the real mistakes in THE RESULT, so they can be corrected.

First fill in "seen". Split the request into its separate claims, at most ten, the important ones first, and for each write what THE RESULT really shows at that spot, as if you had never read the request. Be exact about what touches what: whether two things are joined, touching, or have a clear gap with background showing between them, which hand holds what, and where a blade begins and ends. Then look at every hand, limb, face and weapon the same way. Only then list the mistakes. These are mistakes:
- Something asked for is missing, or is different: a person, an action, a wound, a weapon, the place, the weather, how many there are. If a head should be cut off and it is still joined to the neck, that is a mistake.
- Bodies and objects that cannot be: extra, missing or melted fingers, an extra arm, a hand that is not holding what it should, a bent or doubled blade, a weapon passing through something it should not.
- A character who does not match their own picture: the face, hair, ears, armour, clothes or weapon, unless the author or the painter's words asked for it to be different.
- If a picture from before the change is given: a change that was asked for and did not happen, or happened only in some places. Compare the same spot in both pictures for every single change, one by one, and compare the colour of the parts that should match. And something that changed although nobody asked for it.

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
