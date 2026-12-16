// A guard against runaway replies. Small models sometimes fall into a loop:
// one endless sentence that keeps restating where everyone is and why, or the
// same words coming round again and again. While a reply streams in, this
// looks for that, and says where to cut the reply back to: the end of the
// last good sentence before the loop began.
//
// It remembers what it has already read, so each new piece of the reply costs
// only the new words. (Re-reading the whole reply on every piece grew with the
// square of its length, and long replies used up the server's time allowance.)

// No real sentence in a role-play reply runs this long.
const MAX_SENTENCE_WORDS = 70;
// The same run of this many words twice in one reply means it is looping.
const REPEAT_WORDS = 8;

// Where sentences end: . ! ? or … , then any closing quote or bracket, then a
// space or a line break. A line break on its own also ends one.
const ENDS = /[.!?…]+["'”’)\]*_]*(?=\s)|\n/g;
const WORD = /[\p{L}\p{N}'’]+/gu;
// How far back to look again for a sentence ending that was still waiting
// for the space after it when the last piece arrived.
const BACK = 16;

/**
 * Make a guard for one reply. Feed it each new piece as it arrives: it returns
 * null while the reply looks healthy, and once the reply starts to run away,
 * the position in the whole text to cut it back to.
 */
export function runawayGuard() {
  let text = '';
  let wordPos = 0; // where the next unread word starts
  let endPos = 0; // where to look for sentence endings next
  const ends = []; // positions just after each sentence ending, in order
  const words = []; // [lowercased word, position], in order
  const seen = new Set(); // every run of REPEAT_WORDS words so far
  let sentenceFirstWord = 0; // index in words of the first word of the current sentence

  /** The last sentence end at or before a position, or 0. */
  function endBefore(pos) {
    let lo = 0;
    let hi = ends.length - 1;
    let best = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] <= pos) { best = ends[mid]; lo = mid + 1; } else hi = mid - 1;
    }
    return best;
  }

  return function feed(piece) {
    text += piece;
    let cut = null;
    const cutAt = (pos) => { if (cut === null || pos < cut) cut = pos; };

    // New whole words. A word touching the very end may still be growing,
    // so it waits for the next piece.
    const newFrom = words.length;
    WORD.lastIndex = wordPos;
    let m;
    while ((m = WORD.exec(text)) !== null) {
      const stop = m.index + m[0].length;
      if (stop >= text.length) break;
      wordPos = stop;
      words.push([m[0].toLowerCase(), m.index]);
    }

    // New sentence endings, and the length of the sentence each one closes.
    ENDS.lastIndex = Math.max(0, endPos - BACK);
    while ((m = ENDS.exec(text)) !== null) {
      const end = m.index + m[0].length;
      if (ends.length && end <= ends[ends.length - 1]) continue;
      let first = sentenceFirstWord;
      while (first < words.length && words[first][1] < end) first++;
      if (first - sentenceFirstWord > MAX_SENTENCE_WORDS) cutAt(ends.length ? ends[ends.length - 1] : 0);
      ends.push(end);
      sentenceFirstWord = first;
    }
    endPos = text.length;

    // The sentence still being written, if it has already run too long.
    if (words.length - sentenceFirstWord > MAX_SENTENCE_WORDS) cutAt(ends.length ? ends[ends.length - 1] : 0);

    // The same run of words a second time.
    for (let k = Math.max(newFrom, REPEAT_WORDS - 1); k < words.length; k++) {
      const from = k - REPEAT_WORDS + 1;
      let key = words[from][0];
      for (let i = from + 1; i <= k; i++) key += ' ' + words[i][0];
      if (seen.has(key)) { cutAt(endBefore(words[from][1])); break; }
      seen.add(key);
    }
    return cut;
  };
}

/** The same check on a finished text in one go (for tests). */
export function runawayCut(text) {
  return runawayGuard()(text + ' ');
}
