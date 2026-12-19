// Old news. Once something has happened (a beating, a kiss, a dropped bucket)
// the storyteller tends to bring it back in reply after reply: "your ribs still
// ached from her beating", "his bruised face", "like you dropped those buckets".
// It does so because the reminders are all around it: in its own earlier
// replies, which it copies, and in the notes it is given.
//
// This takes the reminders away. Plain code, no model calls, so it adds no wait,
// and it can be tested on its own:
//
//   raisesBody     whether the player's line is about their body or their wounds
//   oldWounds      sentences that only look back at an injury
//   withoutEchoes  a reply without those sentences, for the storyteller's eyes only
//   spentEvents    things the player told that have been played out already, and
//                  that the recent replies keep coming back to
//   blows          whether someone is being hurt in a reply, here and now
//   tidyNotes      the checker's notes without the reminders

const PART = '(?:ribs?|jaw|lips?|mouth|face|cheeks?|nose|eyes?|head|skull|scalp|throat|neck|shoulders?|collarbone|arms?|elbow|wrists?|hands?|fingers|knuckles|chest|stomach|belly|side|sides|back|spine|hips?|legs?|thighs?|knees?|shins?|ankles?|feet|foot|body|skin|muscles|bones)';
const MARK = '(?:bruis(?:es?|ing)|cuts?|wounds?|injur(?:y|ies)|welts?|swelling|scabs?|stitches|bandages?|black eye|split lip|scrapes?|burns?|lashes|sore spots?)';
const HURT = '(?:bruised|battered|sore|aching|throbbing|swollen|split|broken|cracked|tender|healing|still-healing|half-healed|injured|wounded|bandaged|beaten|bloodied|raw|stiff|yellowing|scabbed)';
const FEEL = '(?:ach(?:e|es|ed|ing)|throb(?:s|bed|bing)?|st(?:ing|ings|ung|inging)|burn(?:s|ed|ing)?|smart(?:s|ed|ing)|hurt(?:s|ing)?|protest(?:s|ed|ing)?|pulsed|twinged?|screamed|complained|pull(?:s|ed|ing) at)';
const DEED = '(?:beating|thrashing|kicking|whipping|flogging|punishment|blows?|punch(?:es)?|slaps?|kicks?|kiss|fists?|boots?|fall)';

// A sentence that looks at an injury already there, instead of one being done.
const LINGERS = [
  // "your ribs still ached", "your body ached from the beating"
  new RegExp(`\\byour (?:[a-z-]+ ){0,3}?${PART}\\b[^.!?]{0,40}?\\b(?:still|yet|again)\\b[^.!?]{0,30}?\\b${FEEL}`, 'i'),
  new RegExp(`\\b${FEEL}\\b[^.!?]{0,40}?\\b(?:from|where|since|after)\\b[^.!?]{0,30}?\\b(?:${DEED}|she'd|he'd|they'd|had|last night|yesterday|before|earlier|days)\\b`, 'i'),
  // "the bruises on your ribs", "your still-healing bruises"
  new RegExp(`\\b(?:the|your|old|fading|dark|purple|yellow(?:ing|ed)?|fresh|healing|still-healing) (?:[a-z-]+ ){0,2}?${MARK}\\b[^.!?]{0,30}?\\b(?:on|along|across|around|over|at|had|were|from|still|that)\\b`, 'i'),
  new RegExp(`\\b(?:your|the) (?:[a-z-]+ ){0,2}?${MARK}\\b(?=[\\s,.]*(?:$|and|before|with|as|then|,))`, 'i'),
  // "your bruised face", "your sore ribs"
  new RegExp(`\\b(?:your|those|the) (?:[a-z-]+ ){0,2}?${HURT}(?:,? (?:and )?[a-z-]+)? ${PART}\\b`, 'i'),
  // "the dull ache in your ribs", "the pain in your side"
  new RegExp(`\\b(?:ache|soreness|stiffness|throb(?:bing)?|dull pain|pain) (?:still )?(?:in|along|across|of|from) (?:your|the|her|his)\\b`, 'i'),
  new RegExp(`\\b(?:the )?(?:memory|reminder|echo|sting|taste|ghost|weight) of (?:her|his|their|the|that|last) (?:[a-z'-]+ ){0,3}?(?:${DEED}|hands?|lips|night|fist|voice)\\b`, 'i'),
  new RegExp(`\\b(?:since|from|after) (?:that|the|her|his|their|your) (?:first |last )?(?:[a-z]+ )?${DEED}\\b`, 'i'),
];
// Someone is doing it right now: that is the story, not a reminder.
const HAPPENING = /\b(?:struck|slammed|drove|cracked|crunched|snapped|connected|landed|collided|caught you|hit you|punched|kicked|stomped|whipped|slapped|backhanded|twisted|wrenched|gave way|gave with|split open|tore|sliced|dug into|sank into|blood (?:ran|poured|filled|spilled|dripped|sprayed))\b/i;

const RAISED = new RegExp(`\\b(?:${MARK}|${HURT}|hurts?|hurting|ach(?:e|es|ed|ing)|pain|painful|bleed(?:s|ing)?|bled|blood|heal(?:s|ed|ing)?|healer|infirmary|medic|limp(?:s|ing|ed)?|winc(?:e|es|ed|ing)|scars?|ribs?|beat(?:en|ing)?|undress|strip|bathe?|bath|medicine|salve|stitch(?:es)?|sick|fever)\\b`, 'i');

/** Whether the player's own line is about their body or their wounds. */
export const raisesBody = (line) => RAISED.test(String(line || ''));

/** Whether someone is being hurt in this reply, rather than nursing an old wound. */
export const blows = (reply) => (String(reply || '').match(new RegExp(HAPPENING.source, 'gi')) || []).length >= 2;

/** A paragraph cut into speech and sentences of narration, in order. */
function pieces(paragraph) {
  const out = [];
  for (const part of paragraph.split(/(["\u201c][^"\u201c\u201d]*["\u201d])/)) {
    if (!part) continue;
    if (/^["\u201c]/.test(part)) { out.push({ talk: true, text: part }); continue; }
    // ", she said, her eyes on your bruised face." belongs to the speech before it.
    for (const s of part.match(/[\s\S]+?(?:[.!?…]+(?=\s|$)|$)/g) || []) if (s) out.push({ talk: false, text: s, tag: out.at(-1)?.talk && /^\s*[a-z,]/.test(s) });
  }
  return out;
}

const lingers = (s) => LINGERS.some((re) => re.test(s)) && !HAPPENING.test(s);

/** Sentences of narration in a reply that only look back at an injury or an old event. */
export function oldWounds(reply) {
  return String(reply).split(/\n+/).flatMap((p) => pieces(p)).filter((x) => !x.talk && lingers(x.text)).map((x) => x.text.trim());
}

/**
 * A reply without its sentences about old injuries. Used on the copies of
 * earlier replies the storyteller is shown, so it does not pick the habit up
 * from itself. What the player reads and what is saved stays as it was.
 */
export function withoutEchoes(reply) {
  const text = String(reply);
  const kept = text.split(/(\n+)/).map((p, i) => {
    if (i % 2 || !p.trim()) return p;
    const all = pieces(p);
    const left = all.filter((x) => x.talk || x.tag || !lingers(x.text));
    if (left.length === all.length) return p;
    // Two speeches that now stand side by side become one.
    return left.map((x) => x.text).join('').replace(/["\u201d]\s*["\u201c]/g, ' ').replace(/ {2,}/g, ' ').trim();
  }).join('').replace(/\n{3,}/g, '\n\n').trim();
  // A reply that is mostly about a wound is about that wound: leave it whole.
  return kept.length >= text.length * 0.5 ? kept : text;
}

// Words that say nothing about which event is meant.
const PLAIN = new Set(`about after again against all also and another are around away back because been before but came can captain could did does done down
 each even every everyone everything first for from front get gets got had has have he her here him his how human into just keep keeps later like made make
 makes me middle more most much my myself night morning day evening week month never next not nothing now off one only other our out over people put ranger rangers
 she some someone something still take takes tells that the their them then there they thing this time told too took two under until very want wants was way well
 were what when where which while who why will with without would you your says said asks asked goes went come comes look looks room angry anger drunk lonely
 call calls called tired because office yard hall camp forest world floor ground hands hand face`.split(/\s+/));
const stem = (w) => w.toLowerCase().replace(/(?:ping|pped|pps)$/, 'p').replace(/(?:ing|ed|es|s)$/, '');

/**
 * Events the player told a while ago that recent replies still come back to.
 * told: [{ text, ago }], ago being how many replies have been written since.
 * Returns their texts, so the next reply can be told to let them go.
 */
export function spentEvents(told, replies, newest = '', names = []) {
  const known = new Set(names.flatMap((n) => String(n).split(/\s+/)).map(stem));
  const words = (t) => [...new Set((String(t).match(/[A-Za-z]{4,}/g) || []).filter((w) => !PLAIN.has(w.toLowerCase())).map(stem).filter((w) => w.length > 2 && !known.has(w)))];
  const now = new Set(words(newest));
  return told.filter(({ text, ago }) => {
    if (ago < 2) return false; // being played out, or still being answered
    const mine = words(text);
    if (!mine.length || mine.some((w) => now.has(w))) return false;
    // Only the replies written since it was played out and answered, and only
    // a sentence that shares two telling words with it ("dropped those
    // buckets"). One alone ("water") proves nothing, unless it is all there is.
    const need = Math.min(2, mine.length);
    const later = replies.slice(-Math.min(3, ago - 1)).flatMap((r) => String(r).split(/(?<=[.!?])\s+|\n+/)).map((s) => new Set(words(s)));
    return later.some((s) => mine.filter((w) => s.has(w)).length >= need);
  }).map(({ text }) => text.slice(0, 120));
}

const headed = (name) => new RegExp(`^[\\s*_#-]*${name}[\\s*_]*:[\\s*_]*`, 'i');
const HEADS = ['WHERE THINGS STAND', 'WOUNDS', 'ANSWER THIS', 'STOP REPEATING', 'KEEP PRIVATE', 'MOVE IT FORWARD'];

/** The checker's notes as { heading: text }, in the order they came. */
function sections(notes) {
  const out = [];
  for (const line of String(notes).split('\n')) {
    const head = HEADS.find((h) => headed(h).test(line));
    if (head) out.push({ head, text: line.replace(headed(head), '').trim() });
    else if (out.length) out.at(-1).text = `${out.at(-1).text}\n${line}`.trim();
    else if (line.trim()) out.push({ head: '', text: line.trim() });
  }
  return out;
}

/**
 * The checker's notes without the reminders. Wounds are passed on only when
 * they matter right now, and a secret only when the person the player is dealing
 * with really does not know it: telling the storyteller every time that "only
 * Ilmyn knows that she beat him" is what kept the beating in the story.
 * settled: that person has been in the story for a while, and the secret has
 * been kept so far, so the general rule about secrets is enough.
 */
export function tidyNotes(notes, { wounds = false, dealingWith = '', settled = false } = {}) {
  const first = String(dealingWith).trim().split(/\s+/)[0].toLowerCase();
  const aboutWounds = (s) => new RegExp(`\\b(?:injur(?:y|ies|ed)|${MARK}|${HURT}|beaten|beating|unharmed|no visible)\\b`, 'i').test(s);
  return sections(notes).map(({ head, text }) => {
    if (head === 'WOUNDS') return wounds && !/^["'\s]*(?:nothing|none|n\/a)\b/i.test(text) ? `WOUNDS: ${text}` : '';
    if (head === 'WHERE THINGS STAND' && !wounds) {
      text = text.split(/(?<=[.!?])\s+|\n+/).filter((s) => !aboutWounds(s)).join(' ');
    }
    if (head === 'KEEP PRIVATE') {
      const items = text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.replace(/^[\s*•-]+/, '').trim()).filter((s) => /\bknows?\b/i.test(s));
      const secret = items.filter((s) => {
        const knows = s.split(/\bknows?\b/i)[0].toLowerCase();
        return !first || !knows.includes(first);
      }).slice(0, 2);
      if (settled || !secret.length) return '';
      text = `${secret.join(' ')} ${dealingWith || 'The character here'} does not know, and nobody brings it up.`;
    }
    if (!text) return '';
    return head ? `${head}: ${text}` : text;
  }).filter(Boolean).join('\n');
}
