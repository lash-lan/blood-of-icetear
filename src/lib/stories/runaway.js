// A guard against runaway replies. Small models sometimes fall into a loop:
// one endless sentence that keeps restating where everyone is and why, or the
// same words coming round again and again. While a reply streams in, this
// looks for that, and says where to cut the reply back to: the end of the
// last good sentence before the loop began.

// No real sentence in a role-play reply runs this long.
const MAX_SENTENCE_WORDS = 70;
// The same run of this many words twice in one reply means it is looping.
const REPEAT_WORDS = 8;

// Where sentences end: . ! ? or … , then any closing quote or bracket, then a
// space or a line break. A line break on its own also ends one.
const ENDS = /[.!?…]+["'”’)\]*_]*(?=\s)|\n/g;

/** The positions just after each sentence ending in the text. */
function sentenceEnds(text) {
  const out = [];
  for (const m of text.matchAll(ENDS)) out.push(m.index + m[0].length);
  return out;
}

/** The last sentence end at or before a position, or 0. */
function endBefore(ends, pos) {
  let best = 0;
  for (const e of ends) if (e <= pos) best = e; else break;
  return best;
}

/**
 * Returns null while the reply looks healthy. Once it starts to run away,
 * returns the position to cut it back to.
 */
export function runawayCut(text) {
  const ends = sentenceEnds(text);

  // One sentence that never ends.
  const lastEnd = ends.length ? ends[ends.length - 1] : 0;
  const current = text.slice(lastEnd);
  if (current.split(/\s+/).filter(Boolean).length > MAX_SENTENCE_WORDS) return lastEnd;
  for (let i = 0; i < ends.length; i++) {
    const start = i ? ends[i - 1] : 0;
    if (text.slice(start, ends[i]).split(/\s+/).filter(Boolean).length > MAX_SENTENCE_WORDS) return start;
  }

  // The same long run of words twice.
  const words = [...text.matchAll(/[\p{L}\p{N}'’]+/gu)];
  const seen = new Map();
  for (let i = 0; i + REPEAT_WORDS <= words.length; i++) {
    const key = words.slice(i, i + REPEAT_WORDS).map((w) => w[0].toLowerCase()).join(' ');
    if (seen.has(key)) return endBefore(ends, words[i].index);
    seen.set(key, i);
  }
  return null;
}
