// Narrated events. When the player writes "she beat me up because she is angry"
// or "two guards drag me to the cells", that is the author saying what happens,
// not the character talking. The storyteller then shows it happening, in
// detail, before carrying on with what comes after.
//
// Plain code looks for the clearest kind first (someone does something to the
// player), because the model sometimes takes such a line for speech or for a
// private thought. Everything else is left to the interpreter's reading.
//
// A line can also only mention something from before ("still sore from when she
// beat me", "the sword she gave me"). That is not happening again, so it is
// kept apart from events and never played out a second time.
//
// Nothing here talks to the database or a model, so it can be tested on its own.

// What people do to each other: [plain form, past form(s)]. Forms ending in
// -s, -ed and -ing are worked out from the plain form.
const IRREGULAR = { beat: 'beat|beaten', hit: 'hit', throw: 'threw|thrown', take: 'took|taken', bring: 'brought', lead: 'led', send: 'sent',
  show: 'showed|shown', teach: 'taught', give: 'gave|given', hold: 'held', catch: 'caught', find: 'found', wake: 'woke|woken', leave: 'left',
  break: 'broke|broken', bite: 'bit|bitten', strike: 'struck|stricken', fight: 'fought', make: 'made', bind: 'bound', hurt: 'hurt', cut: 'cut',
  steal: 'stole|stolen', feed: 'fed', spit: 'spat', let: 'let', put: 'put', bend: 'bent', fling: 'flung', swing: 'swung', drive: 'drove|driven',
  sweep: 'swept', tear: 'tore|torn', shake: 'shook|shaken', drown: 'drowned', run: 'ran', sit: 'sat', set: 'set', forbid: 'forbade|forbidden', lay: 'laid' };
// Things that are worth a scene of their own.
const BIG = ('beat hit punch kick slap shove push pull drag throw fling grab seize choke strangle whip lash flog cane thrash pummel batter cut stab slash '
  + 'slam smash knock pin tie bind chain shackle lock cage carry haul march escort lead take bring teach train show heal bandage patch treat kiss hug hold '
  + 'trip tackle mock insult humiliate punish question interrogate accuse arrest capture catch corner surround attack ambush jump chase hunt save rescue '
  + 'protect defend shield free release force make strip search rob break burn brand scratch bite twist bend lift drop dump toss smack backhand headbutt knee '
  + 'elbow disarm wrestle overpower duel spar fight challenge threaten scold wound injure hurt torture bully torment tease trick betray deceive squeeze crush '
  + 'stomp strike drown tear shake drive sweep scream yell shout corner').split(' ');
// Things that usually only take a moment.
const SMALL = ('give hand offer send call summon invite wake find follow stop block leave abandon ignore watch stare glare look smile nod laugh spit touch pat '
  + 'comfort help feed clean wash dress let put tell ask order command warn blame run walk sit set forbid lay').split(' ');

const doubled = /^(?:[a-z]*[^aeiou])?[aeiou][bdglmnprt]$/;
/** Every "she ___ me" form of a verb (singular), and the plain form for "they ___ me". */
function forms(v) {
  const s = /(?:s|sh|ch|x|z)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`;
  const stem = v.endsWith('e') ? v.slice(0, -1) : /[^aeiou]y$/.test(v) ? v.slice(0, -1) + 'i' : doubled.test(v) ? v + v.at(-1) : v;
  return { one: `${s}|${IRREGULAR[v] || `${stem}ed`}`, ing: `${v.endsWith('ie') ? `${v.slice(0, -2)}y` : v.endsWith('e') && v !== 'knee' ? v.slice(0, -1) : doubled.test(v) ? v + v.at(-1) : v}ing`, done: IRREGULAR[v] || `${stem}ed` };
}
const all = [...new Set([...BIG, ...SMALL])];
const ONE = all.map((v) => forms(v).one).join('|');
const ING = all.map((v) => forms(v).ing).join('|');
const PLAIN = all.join('|');
// What can have been done to the player: "I get dragged", "we were ambushed".
const DONE_TO = BIG.filter((v) => !['make', 'show', 'scream', 'yell', 'shout', 'break', 'burn', 'train'].includes(v)).map((v) => forms(v).done).join('|') + '|shown|woken|summoned|called|stopped|left behind|trained';

// Words that turn what follows into a wish, a plan, a fear or a feeling.
const NOT_REAL = "(?:will|would|can|could|should|shall|may|might|must|won't|wouldn't|can't|couldn't|shouldn't|wants?|wanted|needs?|needed|going to|gonna|about to|never|didn't|doesn't|don't|not|isn't|wasn't|likes?|loves?|hates?|seems?|looks like|reminds?|if|when|has|have|had|he'll|she'll|they'll|i|you|she|he|they)";
const GAP = `(?:,?\\s+(?!${NOT_REAL}\\b)[\\w'\\u2019-]+){0,10}?,?\\s+`;
const ME = "(?:me|us|my|our)\\b";
const TO_ME = `(?:\\s+(?!like\\b)[\\w'\\u2019-]+){0,6}?\\s+${ME}`;

const COUNTED = '(?:two|three|four|five|six|several|some|both|a (?:few|couple|pair|group|bunch|gang)(?: of)?|the other|the rest of the|more)';
const CROWD = "(?:they|(?:the|her|his|their|these|those) (?:[\\w'-]+ ){0,3}?[\\w'-]+s)";
const SOMEONE = "(?:she|he|someone|somebody|everyone|everybody|one of (?:them|the [\\w'-]+)|(?:the|a|an|one|another|her|his|their) [\\w'-]+)";
// Words that start a sentence with a capital but are nobody's name.
const NOT_NAMES = new Set(('please just now then when if why what how who where stop never maybe perhaps yes yeah no nope okay fine and but so because captain sir human after before '
  + 'while once until today tonight tomorrow yesterday suddenly finally later let get this that these those there here the she he they someone everyone nobody').split(' '));

const SPOKEN = /\b(?:you|your|you're|youre|you've|youve|yours|sir|my lady|milady|my lord|ma'am)\b|(?:^|,)\s*captain\s*(?:[,.!?]|$)|^\s*(?:yes|yeah|no|nope|please|sorry|hey|look|listen)\b/i;
// The player's own words about something, or a wish, a question or a condition.
const IN_MIND = /\b(?:i|we)(?:'m|\u2019m| am)?\s+(?:[\w']+\s+){0,2}?(?:think|thought|wonder\w*|hop(?:e|ed|ing)|fear\w*|feel\w*|felt|kn[oe]w|remember\w*|imagin\w*|dream\w*|believe\w*|guess|swear|worr\w*|wish\w*|tell|told|say|said|ask|asked|explain\w*|whisper\w*|mutter\w*|report\w*|lie|lied|afraid|scared|want|need)\b[^.!?\n]*$|\b(?:if|unless|until|till|whether|why|maybe|perhaps|before|don't let|dont let)\b[^.!?\n]{0,40}$/i;
// Looking back on something, which is as likely to be talk as telling.
const LOOKING_BACK = /\b(?:yesterday|last (?:night|week|month|year|time)|earlier|ago|already|the other (?:day|night))\b/i;

// "after she beat me", "because she hit me", "where she kicked me", "the way she
// taught me": what follows is something from before, not something happening now.
const BACK_TO = new RegExp("(?:\\b(?:since|because|cause|cuz|even though|although|though|despite|now that|how|what|where|whom|which|who|that)"
  + "|\\b(?:from|of|about|like|for|remember(?:ing)?) (?:when|the time|how|what)"
  + "|\\bthe (?:[\\w'-]+ )?(?:way|day|night|morning|evening|week|time|moment|place|spot|reason)(?: (?:that|when|where))?)\\s+(?:(?:[a-z]+ly|just|once|all)\\s+)?$", 'i');
const AFTER = /\b(?:ever since|after|once)\s+(?:(?:[a-z]+ly|just)\s+)?$/i;
// "after that she ...", "because of this they ...": the story carries on.
const ONWARD = /\b(?:after|because of|with|at|on|despite|for) (?:that|this|it|which|what)[,\s]*$|\b(?:and|but|so|then) that\s+$|,\s*where\s+$/i;
// "the bread she gave me", "the collar they put on me", "the cell they locked me in"
const THING = /\b(?:the|an?|my|her|his|their|our|this|that|these|those|some|any|every|all|both|no)\s+(?:[\w'-]+\s+){1,3}$/i;
const GIVING = new Set('give hand offer send bring show teach feed tell put cut do make let leave throw take burn carve'.split(' ').flatMap((v) => [v, ...`${forms(v).one}|${forms(v).done}`.split('|')]));

/** Whether a match in a sentence only looks back on something. at: where the doing word starts. */
function looksBack(sentence, m, at) {
  const before = sentence.slice(0, m.index + (m[0].length - m[0].trimStart().length));
  const verb = m.groups.verb;
  const after = sentence.slice(at + verb.length);
  const past = !/s$/i.test(verb);
  // "the Ranger who beat me up", but not "a Ranger who grabs me".
  if (/\b(?:who|that|which|whom)\s+(?:(?:[a-z]+ly|just|once)\s+)?$/i.test(sentence.slice(m.index, at))) return past && !/^\W*(?:an?|some|someone|somebody|another|one of|two|three|several)\b/i.test(m[0]) ? 'who' : '';
  if (ONWARD.test(before)) return '';
  if (AFTER.test(before)) return 'after';
  if (BACK_TO.test(before)) {
    if (/\b(?:who|that|which)\s+(?:[a-z]+ly\s+)?$/i.test(before) && !past) return '';
    return 'back';
  }
  // "the knife the cook gave me": the thing itself was taken for the one doing it.
  const ofThing = /^\W*(?:the|an?|my|her|his|their|this|that|these|those) [\w'-]+\s+(?:(?:the|an?|my|her|his|their|one of the) [\w'-]+|[A-Z][\w'-]+|she|he|they)\s+$/.test(sentence.slice(m.index, at));
  if (ofThing || (THING.test(before) && !/[,;:]\s*$/.test(before))) {
    // Given, with nothing named after "me": the thing is what was given.
    if (GIVING.has(verb.toLowerCase()) && /^\s+(?:to\s+)?(?:me|us)\b(?!\s+(?:an?|the|some|my|her|his|their|another|one|two|three|that|this|how|to|what|where)\b)/i.test(after)) return 'thing';
    if (/^\s+(?:on|in|into|to|across|over|around|round|under)\s+(?:me|us|my|our)\b/i.test(after)) return 'thing';
    if (/^\s+(?:me|us)\s+(?:in|into|to|with|at|on|against|for|from|under)\s*(?:$|[,.;!]|and\b|then\b|is\b|was\b)/i.test(after)) return 'thing';
  }
  return '';
}

const withoutSpeech = (t) => t.replace(/["\u201c\u201d][^"\u201c\u201d]*(?:["\u201c\u201d]|$)/g, (m) => ' '.repeat(m.length));
const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The full names ("Fenira Stonegrove") that turn up in some text. */
export function namesIn(text) {
  return [...new Set(String(text || '').match(/\b[A-Z][a-z]{2,}(?:[-'][A-Za-z]+)? [A-Z][a-z]{2,}\b/g) || [])]
    .filter((n) => !NOT_NAMES.has(n.split(' ')[0].toLowerCase()));
}

/**
 * What the player's line says happens to their character, or null. Only finds
 * the plain cases: someone does something to "me", or "I get" something done.
 * names: people known to the story, so "hannarial hits me" works in lower case.
 * earlier: the story so far, to tell whether "after she beat me" is news.
 * Returns { text, who, big }: the sentences that say it, who does it, and
 * whether it deserves a scene of its own.
 */
export function eventIn(line, names = [], earlier = null) {
  const { events, back } = scan(line, names);
  // "After she beats me up, I crawl home" tells something new if the story has
  // not shown it yet. Only asked when the story so far is given.
  if (!events.length && earlier !== null) events.push(...back.filter((b) => b.how === 'after' && !shown(b.verb, earlier)).map((b) => ({ ...b, text: b.sentence })));
  if (!events.length) return null;
  return { text: events.map((f) => f.text).join(' '), who: events[0].who, big: events.some((f) => f.big) };
}

/** What a line only mentions from before ("from when she beat me"), or ''. */
export function lookBackIn(line, names = []) {
  return scan(line, names).back.map((b) => b.text).join('; ');
}

const HARM = 'beat hit punch kick slap thrash pummel batter cut stab slash slam smash knock whip lash flog cane choke strike backhand stomp hurt wound injure'.split(' ');
/** Whether some form of a doing word (or another word for hurting someone) is already in the story. */
function shown(verb, earlier) {
  const same = (v) => v === verb || `${forms(v).one}|${forms(v).done}|${forms(v).ing}`.split('|').includes(verb);
  const root = all.find(same);
  const family = HARM.includes(root) ? HARM : [root || verb];
  return new RegExp(`\\b(?:${family.map((v) => `${v}|${forms(v).one}|${forms(v).done}|${forms(v).ing}`).join('|')})\\b`, 'i').test(String(earlier));
}

function scan(line, names) {
  const firsts = [...new Set(names.flatMap((n) => String(n).split(/\s+/)).filter((w) => w.length > 2).map(escape))];
  const known = firsts.length ? `(?:${firsts.join('|')})` : null;
  const one = `(?:${[SOMEONE, known].filter(Boolean).join('|')})`;
  const patterns = [
    // "she beats me up", "the captain walks over and grabs my arm"
    new RegExp(`\\b(?<who>${one})\\b${GAP}(?<verb>${ONE})\\b${TO_ME}`, 'i'),
    // "she is beating me", "she keeps hitting me", "she tries to choke me"
    new RegExp(`\\b(?<who>${one}|${CROWD}|${COUNTED}(?: [\\w'-]+){1,2})\\s+(?:[\\w']+ly\\s+)?(?:is|was|are|were|keeps?|kept|starts?|started|begins?|began)\\s+(?:on\\s+)?(?<verb>${ING})\\b${TO_ME}`, 'i'),
    new RegExp(`\\b(?<who>${one}|${CROWD}|${COUNTED}(?: [\\w'-]+){1,2})\\s+(?:[\\w']+ly\\s+)?(?:tries|tried|try|starts?|started|begins?|began)\\s+to\\s+(?<verb>${PLAIN})\\b${TO_ME}`, 'i'),
    // "they beat me", "two Rangers drag me to the cells"
    new RegExp(`\\b(?<who>${CROWD}|${COUNTED}(?: [\\w'-]+){1,2}|[\\w'-]+ and [\\w'-]+)${GAP}(?<verb>${PLAIN}|${ONE})\\b${TO_ME}`, 'i'),
    // "I get dragged out", "I was beaten"
    new RegExp(`\\b(?:i|we)\\s+(?:get|got|am|was|were|are|end up|ended up)\\s+(?:being\\s+)?(?:[\\w']+ly\\s+)?(?<verb>${DONE_TO})\\b`, 'i'),
  ];
  // A capitalised name the story does not know yet: "Maelith shoves me aside".
  const capital = new RegExp(`(?:^|[\\s,])(?<who>[A-Z][a-z]{2,}(?: [A-Z][a-z]+)?)${GAP}(?<verb>${ONE})\\b${TO_ME}`);

  const events = [];
  const back = [];
  for (const raw of withoutSpeech(String(line || '')).split(/(?<=[.!?\n])\s*/)) {
    const sentence = raw.trim();
    if (!sentence || /\?\s*$/.test(sentence) || SPOKEN.test(sentence) || LOOKING_BACK.test(sentence)) continue;
    // A sentence can mention something old and then tell something new, so
    // after a look back the rest of it is searched as well.
    for (let from = 0; from < sentence.length;) {
      let m = null;
      for (const re of patterns) { m = matchFrom(re, sentence, from); if (m) break; }
      if (!m) {
        const c = matchFrom(capital, sentence, from);
        if (c && !NOT_NAMES.has(c.groups.who.split(' ')[0].toLowerCase())) m = c;
      }
      if (!m) break;
      const verb = m.groups.verb.toLowerCase();
      const at = m.indices.groups.verb[0];
      const big = BIG.some((v) => { const f = forms(v); return verb === v || verb === f.ing || `${f.one}|${f.done}`.split('|').includes(verb); });
      const how = looksBack(sentence, m, at);
      if (how) {
        // From the word that turns it into a look back to the end of that bit.
        const lead = sentence.slice(0, m.index).match(/(?:\b(?:from|of|about|like|the|even|ever)\s+)?[\w'-]+\s*$/)?.[0].length ?? 0;
        const end = m.index + m[0].length + (sentence.slice(m.index + m[0].length).match(/^(?:\s+(?!i\b|and\b|but\b|so\b|then\b)[\w'-]+){0,5}/i)?.[0].length ?? 0);
        back.push({ text: sentence.slice(m.index - lead, end).trim(), who: (m.groups.who || '').trim(), verb, how, big, sentence: sentence.replace(/\s+/g, ' ') });
        from = at + verb.length;
        continue;
      }
      if (!IN_MIND.test(sentence.slice(0, m.index))) events.push({ text: sentence.replace(/\s+/g, ' '), who: (m.groups.who || '').trim(), big });
      break;
    }
  }
  return { events, back };
}

/** The first match at or after a position, with the place of each named part. */
function matchFrom(re, text, from) {
  const g = new RegExp(re.source, `${re.flags}gd`);
  g.lastIndex = from;
  return g.exec(text);
}

const wordsOf = (t) => String(t || '').toLowerCase().match(/[a-z']+/g) || [];
/** How much of some text (0 to 1) is made of words that are also in another. */
export function overlap(text, other) {
  const w = wordsOf(text);
  if (!w.length) return 0;
  const o = new Set(wordsOf(other));
  return w.filter((x) => o.has(x)).length / w.length;
}

/**
 * The final word on a line, from the code's reading and what the interpreter
 * listed as narrated. On a line that jumps ahead in time only the code's own
 * finding counts: the rest is already covered by the time skip's instructions.
 */
export function settleEvent(line, own, narrated = '', spoken = '', skip = null, back = '') {
  if (own) return { ...own, text: overlap(own.text, narrated) > 0.8 && overlap(narrated, line) > 0.8 && narrated.length > own.text.length ? narrated : own.text };
  if (skip) return null;
  const told = String(narrated).replace(/^["'\s]+|["'\s]+$/g, '');
  if (!told || /^(?:nothing|none|n\/a|no\b)/i.test(told) || wordsOf(told).length < 3) return null;
  // Not something the line only mentions from before.
  if (back) {
    const old = new Set(wordsOf(back));
    if (wordsOf(told).filter((w) => !old.has(w)).length < 4 || /\b(?:still|sore|hurts?|ach(?:e|es|ing)|bruise[sd]?|wounds?|scars?)\b/i.test(told)) return null;
  }
  // Not something the interpreter made up, or also heard as speech.
  if (overlap(told, line) < 0.6 || overlap(told, spoken) > 0.7) return null;
  return { text: told, who: '', big: false };
}

/**
 * Put the interpreter's reading right once it is settled that a line tells an
 * event: it is narrated, and not something the player said or thought.
 */
export function tellEvent(reading, event, player) {
  let out = String(reading);
  const line = (k) => new RegExp(`^([\\s*_#-]*${k}[\\s*_]*:[\\s*_]*)(.*)$`, 'im');
  const get = (k) => (out.match(line(k))?.[2] || '').replace(/[*_]/g, '').trim();
  const set = (k, v) => { out = out.replace(line(k), (_, head) => head + v); };
  const empty = (v) => !v || /^["'\s]*(?:nothing|none|n\/a)?["'.\s]*$/i.test(v);
  for (const k of ['SAID ALOUD', 'THOUGHTS', 'DONE']) if (!empty(get(k)) && overlap(get(k), event.text) > 0.7) set(k, 'nothing');
  if (overlap(event.text, get('NARRATED')) < 0.7) set('NARRATED', event.text);
  const quiet = empty(get('SAID ALOUD')) && empty(get('DONE'));
  // "Edric is telling her that..." would turn it back into speech.
  if (quiet) set('MEANING', 'the story shows what is narrated happening, and then goes on from it.');
  if (quiet || !/insolent/i.test(get('TONE'))) set('TONE', `${quiet ? 'neutral' : get('TONE').split(/[.\s]/)[0] || 'neutral'}. Whatever the narration says is done to ${player} really happens. Beyond that, nobody punishes ${player} for this line.`);
  return out;
}

/**
 * The player's line as the storyteller is shown it. On its own, "she beat me up
 * because she is angry" reads like something said to her, and she denies it. So
 * it is marked as the author's telling before the storyteller gets to it.
 */
export function asTold(line, { player, saidAloud }) {
  return saidAloud
    ? `(The author tells what happens next in the story. Only the words ${player} says to someone are spoken: the rest is narration that nobody hears.)\n${line}`
    : `(${player} says nothing. The author tells what happens next in the story, and it is now yours to write out as a scene:)\n${line}`;
}

/** The note for a line that only mentions something from before. */
export function backNote(back, { player }) {
  return `OLD NEWS: in this line, "${back}" only mentions something from before. It is over and it is not happening again: do not show it, retell it or repeat any part of it. Answer what ${player} says and does now. If someone there would remark on it, that is one short remark, and then the talk goes on to something else.`;
}

/**
 * The instructions for a reply to a line that tells an event. They go last of
 * all, because the general rules (short replies, never recap, stay in the
 * moment) would otherwise make the storyteller skip straight past it.
 */
export function eventNote(event, { player, dealingWith, skip }) {
  const pronoun = /^(?:she|he)$/i.test(event.who) && dealingWith ? ` "${event.who[0].toUpperCase()}${event.who.slice(1).toLowerCase()}" is ${dealingWith}.` : '';
  const reason = 'If the line gives a reason, that reason is true and it is the heart of the scene: the reader must be able to see it and hear it, in what sets them off (something real in the scene, never the line itself), in their face and in what they say. If it gives none, let the reason come from who they are and what has been going on.';
  const steps = event.big ? [
    `First paragraph: how it starts. What sets it off, who moves first and what they say. ${reason}`,
    'Second and third paragraphs: the thing itself, from its first moment to its last, move by move in the order it happens, with at least five separate things done, each different, each with what it does to you, and with what they say in between. If it takes you somewhere else, show the way there.',
    'These three paragraphs together run to about 150 to 220 words.',
  ] : [
    `The opening: the event itself, shown as it happens. A few sentences for something small, such as a silence, a look or someone leaving. Two or three full paragraphs for anything bigger, move by move, with what is said and what it does to you. ${reason}`,
  ];
  if (skip) steps.push('If it kept happening during the time that passes, the paragraphs above are one of those times, shown up close. Then one or two sentences on how it went on through that time and what it has left you with. If it happened before the time passes, the time goes by after it, in one or two sentences. This takes the place of the short opening described above.',
    'Last: the new moment after that time, with someone there saying or doing something to you.');
  else steps.push(`Last, one or two paragraphs: what happens next. Carry straight on into the moment after it: the state it has left you in, and what someone there says or does to you now, with real speech. Stop where ${player} can act.`);
  return `PLAY THIS OUT FIRST: "${event.text}"${pronoun} In this line the player is telling the story as its author. ${player} did not say it and nobody heard it, so nobody answers it, doubts it, denies it or talks about it as news. It is true, and it has not happened yet: it happens now, in this reply, exactly as the line says, with the same people, the same act and the same ending. The very first sentence of the reply is already the start of it. Nothing is summed up, and the reply never starts after it is over. Nobody reacts to words, because ${player} said none about it. Invent whatever the line leaves out: the place, the moves, the words. For this one reply, this comes before the rules about length, about staying put and about never recapping. The reply goes like this, in the past tense, speaking to the player as "you" (never "${player}" in the narration):
${steps.map((s) => `- ${s}`).join('\n')}
Show what is done to your body and anything the line itself says ${player} did, but never add words, choices, feelings or thoughts of ${player}'s own. Write only the story itself, with no headings, labels or brackets, and never copy any of these instructions.`;
}
