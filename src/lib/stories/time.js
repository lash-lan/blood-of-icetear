// Time skips. When the player writes "a week passes" or "two months later", that
// is the author moving the story on, not the character talking. Plain code looks
// for it first, because the model sometimes takes it for speech, and works out
// how long it is. Lines that could be either ("a week has passed since I asked
// you") are only marked as possible, and the interpreter decides.
//
// Nothing here talks to the database or a model, so it can be tested on its own.

const NUMBERS = { a: 1, an: 1, one: 1, another: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  couple: 2, few: 3, several: 5, some: 4, many: 10, dozen: 12, half: 0.5 };
const UNITS = { minute: 1 / 1440, hour: 1 / 24, day: 1, night: 1, morning: 1, evening: 1, afternoon: 1, week: 7, fortnight: 14, month: 30,
  season: 90, spring: 90, summer: 90, autumn: 90, fall: 90, winter: 90, year: 365, decade: 3650, century: 36500, centurie: 36500 };

const NUM = '(?:\\d+(?:\\s*(?:-|to|or)\\s*\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty)';
const QTY = `(?:half (?:a|an)|(?:a |the (?:next|following|past) )?(?:couple(?: of)?|few|dozen)|several|some|many|another(?: ${NUM}| few| couple(?: of)?)?|(?:the (?:next|following) )?${NUM}(?: or ${NUM})?|an?|the)`;
const UNIT = '(?:minutes?|hours?|days?|nights?|weeks?|fortnights?|months?|seasons?|years?|decades?|centur(?:y|ies))';
const SPAN = `(?:(?:about|around|almost|nearly|over|roughly|at least|more than|just over|only|exactly|maybe) )?(?:${QTY} )?(?:(?:more|whole|long|full|short|quiet|hard|slow|brutal|miserable|gruelling|grueling|painful|and a half) )*${UNIT}(?: and a half)?`;
const PASSING = '(?:pass(?:es|ed)?|go(?:es)? by|went (?:by|past)|gone (?:by|past)|going by|fl(?:y|ies|ew) (?:by|past)|slip(?:s|ped)? (?:by|past)|roll(?:s|ed)? (?:by|past|on)|crawl(?:s|ed)? (?:by|past)|drag(?:s|ged)? (?:by|on|past)|drift(?:s|ed)? by|elapse[sd]?|com(?:es?|ing) and go(?:es)?|came and went)';
const HELPERS = '(?:(?:has|have|had|is|are|now|already|soon|quickly|slowly|finally|then|just|must) )*';
const START = '(?:^|[.!?\\n,;:*(\\u2026-]\\s*|\\b(?:and|then|so|now|but)\\s+)';
const PART = '(?:morning|day|night|evening|afternoon|week|month|year|season|spring|summer|autumn|winter|dawn)';
const SEASON = '(?:spring|summer|autumn|winter)';

// Each rule: the pattern, and whether the line is certainly narration.
const RULES = [
  // "days turned into weeks"
  [`(?:${UNIT}) (?:slowly |soon |quickly )?(?:turn(?:s|ed)?|bleed(?:s)?|bled|become|became|stretch(?:es|ed)?|melt(?:s|ed)?) (?:in)?to (?<span>${UNIT})`, true],
  // "time skip, 3 weeks", "skip ahead a month", "fast forward two years"
  [`(?:time[- ]?(?:skip|jump)s?|fast[- ]?forward(?:s|ed|ing)?|(?:skip|jump)(?:s|ped|ping)? (?:ahead|forward|to))[\\s:,-]*(?:(?:by|to|of|about) )*(?<span>${SPAN})?`, true],
  // "a week passes", "two months have gone by"
  [`(?<span>${SPAN})(?: or (?:so|two|more))?(?: (?:of|in|at|on) [a-z' ]{2,40}?)? ${HELPERS}${PASSING}`, true],
  // "a week later", "two days after, ..."
  [`(?<span>${SPAN})(?: or (?:so|two|more))? (?:later|afterwards?|after(?=\\s*(?:[,.;:!]|$))|on(?=\\s*(?:[,.;:]|$)))`, true],
  // "over the next few weeks", "for the next month I ..."
  [`(?:over|during|throughout|for|through|in) (?:the course of )?(?:the )?(?:next|following|coming) (?<span>(?:${QTY} )?${UNIT})`, true],
  // "after a week of training, I ..."
  [`${START}(?:after|following) (?<span>${SPAN})`, true],
  // "the next morning", "the following week"
  [`${START}(?:(?:on|by|early|late) )?the (?:very )?(?:next|following) (?<span>${PART})`, true],
  [`later (?:that|the same|this) (?<same>day|night|evening|afternoon|week|month|morning)`, true],
  // "some time passes", "time goes by", "some time later"
  [`(?<open>(?:(?:some|a little|a long|a lot of|much|enough|more) )?(?:time|while) ${HELPERS}${PASSING}|(?:some|a long|a short|a little) (?:time|while) (?:later|after(?:wards?)?\\b)|as time (?:passes|goes (?:on|by)|went (?:on|by)|passed)|much later)`, true],
  [`(?<open>\\b(day|night|week|month) after \\2\\b)`, true],
  // "winter comes", "spring arrived", "winter turns to spring"
  [`(?<span>${SEASON}) ${HELPERS}(?:com(?:es|e)|came|arriv(?:es|ed)|pass(?:es|ed)|end(?:s|ed)|turn(?:s|ed) (?:in)?to ${SEASON}|g(?:oes|ives way|ave way)|went)`, true],
  // Could be narration or talk: the interpreter decides.
  [`(?:for|it(?:'s| has| is|s)? (?:now )?been) (?<span>${SPAN})`, false],
  [`by the (?:end of the |time )?(?<span>${PART}|${UNIT})`, false],
  [`${START}(?:that|in the) (?<same>night|evening|afternoon|morning)`, false],
  [`(?<same>morning|dawn|daylight|night|evening) ${HELPERS}(?:com(?:es|e)|came|falls?|fell|arriv(?:es|ed)|breaks?|broke)`, false],
  [`(?:the )?sun ${HELPERS}(?:rises?|rose|sets?|comes? up|came up)(?<same>)`, false],
].map(([p, certain]) => [new RegExp(p.replace(/ /g, '\\s+'), 'gi'), certain]);

// Signs that a match is talk, a plan or a condition, not narration.
const PLAN_BEFORE = /\b(?:if|when|until|till|unless|before|will|shall|would|could|should|can|might|gonna|going to|wait|give|need|want|promise|let|every|once|not)\b[^.!?\n]{0,25}$|(?:'|\u2019)ll\b[^.!?\n]{0,25}$/i;
const TOLD_BEFORE = /\b(?:say|says|said|saying|tell|tells|told|telling|ask|asks|asked|whisper\w*|shout\w*|yell\w*|repl(?:y|ies|ied)|answer\w*|mutter\w*|explain\w*|lie|lied)\b[^.!?\n]*$/i;
const SPOKEN = /\b(?:you|your|you're|youre|you've|youve|yours|captain|sir|my lady|milady|my lord|ma'am)\b/i;

/** The same line with everything inside quotation marks blanked out. */
const withoutSpeech = (t) => t.replace(/["\u201c\u201d][^"\u201c\u201d]*(?:["\u201c\u201d]|$)/g, (m) => ' '.repeat(m.length));

/** How many days a phrase such as "two or three weeks" is, or null. */
export function daysIn(phrase) {
  const t = String(phrase || '').toLowerCase();
  const unit = t.match(/(minute|hour|day|night|morning|evening|afternoon|week|fortnight|month|season|spring|summer|autumn|winter|year|decade|centurie|century)(s?)\b/);
  if (!unit) return null;
  const before = t.slice(0, unit.index);
  let n = null;
  const digits = before.match(/(\d+)(?:\s*(?:-|to|or)\s*(\d+))?/);
  if (digits) n = digits[2] ? (Number(digits[1]) + Number(digits[2])) / 2 : Number(digits[1]);
  else {
    const words = before.match(/[a-z]+/g) || [];
    const known = words.filter((w) => w in NUMBERS);
    // "a couple", "a few", "another two": the more telling word counts.
    const main = known.filter((w) => !['a', 'an', 'another'].includes(w)).map((w) => NUMBERS[w]);
    n = main.length ? main.reduce((x, y) => x + y, 0) / main.length : known.length ? 1 : null;
  }
  if (n === null) n = unit[2] ? 4 : 1; // "weeks pass" without a number: a handful
  if (/and a half/.test(t)) n += 0.5;
  return n * UNITS[unit[1]];
}

/**
 * The jump in time a player's line makes, or null.
 * certain: it can only be narration. Otherwise the interpreter has the last word.
 * days: how long, or null when the line does not say ("some time passes").
 */
export function timeSkip(text) {
  const line = withoutSpeech(String(text || ''));
  const found = [];
  for (const [re, sure] of RULES) {
    for (const m of line.matchAll(re)) {
      const from = m.index;
      const to = from + m[0].length;
      if (found.some((f) => from < f.to && to > f.from)) continue; // already read as part of another
      const start = Math.max(line.lastIndexOf('.', from), line.lastIndexOf('!', from), line.lastIndexOf('?', from), line.lastIndexOf('\n', from)) + 1;
      const rest = line.slice(to);
      const sentence = line.slice(Math.min(start, from), to + (rest.search(/[.!?\n]|$/)));
      const before = line.slice(Math.min(start, from), from);
      if (/^\s*ago\b/i.test(rest) || PLAN_BEFORE.test(before)) continue;
      // "the next day I will ...": a plan.
      if (/^\s*,?\s*(?:i|we|he|she|they|it)(?:(?:'|\u2019)ll|\s+(?:will|shall|am going|are going|is going))\b/i.test(rest)) continue;
      const since = /^\s*(?:already\s*|now\s*)?since\b/i.test(rest);
      const toSomeone = SPOKEN.test(sentence);
      // "a week has passed since I asked you, captain": both at once is always talk.
      if (since && toSomeone) continue;
      const talk = since || toSomeone || TOLD_BEFORE.test(before);
      const g = m.groups || {};
      const days = g.span ? daysIn(g.span) : 'same' in g && g.same !== undefined ? (/^morning|dawn|daylight/i.test(g.same) ? 0.5 : 0.25) : null;
      found.push({ from, to, days, sentence, certain: sure && !talk, phrase: m[0].replace(/^[\s.!?,;:*(\u2026-]+/, '').replace(/^(?:and|then|so|now|but)\s+/i, '').replace(/\s+/g, ' ').trim() });
    }
  }
  if (!found.length) return null;
  const sure = found.filter((f) => f.certain);
  const use = (sure.length ? sure : found).sort((a, b) => a.from - b.from);
  const known = use.filter((f) => f.days !== null);
  return {
    certain: sure.length > 0,
    days: known.length ? known.reduce((n, f) => n + f.days, 0) : null,
    phrase: use.map((f) => f.phrase).join(', '),
    sentence: use.map((f) => f.sentence).join(' '),
  };
}

/**
 * The final word on a line, from the code's reading and the interpreter's
 * "TIME PASSED" answer together. spoken is what the interpreter heard said aloud.
 */
export function settleSkip(line, interpreted = '', spoken = '') {
  const own = timeSkip(line);
  if (own?.certain) return own;
  const said = String(interpreted).replace(/["\u201c\u201d.]/g, '').trim();
  if (!said || /^(?:nothing|none|no\b|n\/a|not\b|unclear|unknown|zero|0\b)/i.test(said)) return null;
  // If the sentence about time was heard as spoken, it is talk about time, not a jump.
  if (own) {
    const heard = String(spoken).toLowerCase();
    const words = (own.sentence.toLowerCase().match(/[a-z]{4,}/g) || []);
    if (words.length && words.filter((w) => heard.includes(w)).length >= words.length * 0.5) return null;
  }
  if (own) return { ...own, certain: true, days: own.days ?? daysIn(said) };
  // The interpreter alone: only believed if the line mentions time at all.
  const bare = withoutSpeech(String(line || ''));
  if (!/\b(?:hours?|days?|nights?|mornings?|evenings?|weeks?|months?|seasons?|years?|spring|summer|autumn|winter|time|dawn|later|sle(?:ep|pt)|asleep|w[ao]ke)\b/i.test(bare)) return null;
  return { certain: true, days: daysIn(said), phrase: said.slice(0, 60) };
}

/** A number of days in everyday words: 38 becomes "about 5 weeks". */
export function inWords(days) {
  if (days === null || days === undefined) return 'some time';
  if (days < 1) return 'a few hours';
  const say = (n, unit) => { const r = Math.round(n); return `${r === 1 ? (unit === 'hour' ? 'an' : 'a') : r} ${unit}${r === 1 ? '' : 's'}`; };
  if (days < 7) return say(days, 'day');
  if (days < 28) return say(days / 7, 'week');
  if (days < 345) return say(days / 30, 'month');
  return say(days / 365, 'year');
}

/** What that much time does to wounds. */
export function healing(days) {
  if (days === null || days === undefined) return 'wounds have had time to start healing';
  if (days < 1) return 'wounds are as fresh as before, only stiffer';
  if (days < 7) return 'cuts have scabbed over and bruises have darkened, and anything broken is still broken';
  if (days < 28) return 'cuts have closed and bruises are fading, but broken bones are still mending';
  if (days < 90) return 'cuts and bruises are gone, and broken bones have nearly knitted';
  return 'every old wound has healed, leaving scars at most';
}

/** What ought to be different once that much time has gone by. */
function changes(days) {
  if (days !== null && days < 1) return 'It is later the same day, or the next morning. The earlier moment is over and people have gone about their business since.';
  if (days !== null && days < 7) return 'A few days of the same routine have gone by. Whatever was ordered or promised before has been done, or is overdue.';
  if (days !== null && days < 28) return 'There is a routine by now: work, meals, where {player} sleeps, who gives {player} orders. Orders and threats from before have been carried out or replaced by new ones.';
  if (days !== null && days < 345) return 'Life has properly moved on: {player} knows the place, the work and the people, duties have changed, people have come and gone, and the season is turning. What was urgent back then is settled or forgotten.';
  if (days !== null) return 'Years change people and places: ranks, duties, friendships, feuds and who is still there. {player} is older, and so is every other human. Nobody is still talking about what was urgent back then.';
  return 'Enough time has gone by for things to have moved on: orders from before have been carried out, and there is new business.';
}

/** The storyteller's instructions for a reply that follows a jump in time. */
export function skipNote(skip, { player, character, open }) {
  const span = inWords(skip.days);
  return `TIME HAS PASSED: ${span}. In this line the player is telling the story as its author ("${skip.phrase}"). ${player} did not say it and nobody heard it. No character answers it, repeats it, sums it up or remarks on how long it has been: the length of time belongs in the narration only, and never appears inside quotation marks in this reply (no "${span[0].toUpperCase()}${span.slice(1)}," she said). It has simply happened, and the story is now ${span} later. For this one reply, these instructions come before the rules about staying in the scene and never recapping:
1. This reply may run about 60 words longer than usual. Open with one to three plain sentences of narration, in the past tense and speaking to the player as "you" (never "${player}" or "he" or "she"), that carry them across that time: what it was like here and what is different now. Build it from what the line itself says about that time and from what was already going on. ${changes(skip.days).replaceAll('{player}', player)}
2. Then begin a new moment in the present, ${span} after the last one. ${open
    ? `Choose where ${player} would be by now and who would be there, either ${character} or someone else the story has already shown, busy with something of their own, and let them come to ${player} with something new: an order, a problem, news, a demand.`
    : `Whatever else the line has ${player} say or do happens now, after that time, and that is what people react to.`} The first thing anyone says is about their own business now, not about the time that has passed or what the line told about it. It is not the same conversation, pose or spot as before: that exchange ended ${span} ago.
3. Do not look back at what happened before the jump: no old beatings, quarrels or mistakes. If an old wound really gets in the way in the new moment, then by now ${healing(skip.days)}. Otherwise leave wounds out.
4. Everyone else has lived through that time too. They know ${player} better by now, and are no kinder for it.
Never invent anything important that ${player} chose, said or felt during that time. Only the line itself decides that.`;
}

// ---- the story's clock ------------------------------------------------------

// One line of the scene record keeps count, so that later replies still know
// how much time has gone by. "(day 38)" is what the next count starts from.
export function clockLine(total, skip) {
  return `WHEN: ${total < 1 ? inWords(skip.days) : `at least ${inWords(total)}`} since the story began (day ${Math.max(1, Math.round(total))}). The last jump in time was ${inWords(skip.days)}: everything before it is at least that long ago, and any date in the files counts from the beginning.`;
}

export const clockIn = (scene) => String(scene || '').match(/^WHEN: .*$/m)?.[0] || '';
export const clockDays = (scene) => Number(clockIn(scene).match(/\(day (\d+)\)/)?.[1] || 0);
