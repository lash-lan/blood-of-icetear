// Keeping the story varied. Plain code, no model calls, so it adds no wait.
//
// wornWords: the storyteller tends to fasten onto one subject or habit and
// bring it up in reply after reply (Ashwinter, a hand on a blade's hilt).
// This finds the words that keep coming back across the recent replies, so the
// next reply can be told to leave them alone.
//
// freshNames: names for anyone new who turns up in the story, so a side
// character is never just "the elf" or "the guard", and the storyteller does
// not keep reaching for the same few names.

// Words too ordinary to count as a subject or a habit.
const ORDINARY = new Set(`your youre about above across after again against almost along already also although always among another
answer answered anyone anything around asked away back because been before behind being below beside between body both
breath came cannot close closer come comes coming could does doing done down during each either else enough even ever every
everyone everything eyes face felt fine first from gave give given goes going gone good hand hands hard have having head hear
heard held here herself himself hold holding into itself just keep kept knew know known last least leaned leave left less
like little long look looked looking looks made make many maybe might more most mouth much must myself need needed never next
nothing once only onto other over own part people perhaps place pulled pushed quiet quietly rather really right said same
says second seemed shall should side since slowly some someone something soon speak spoke stand standing step stepped still
stood such sure take taken than that thats their theirs them themselves then there these they thing things think this those
though thought through time today told took toward towards turn turned under until upon very voice wanted wants watched
watching well went were what when where which while whole will with within without word words would yours yourself
didnt dont wont cant youre youve youll shes thats theres whats theyre youd shed couldnt wouldnt shouldnt isnt wasnt arent
doesnt hasnt havent hadnt werent theyd theyll
human humans elf elves elven ranger rangers captain lady lord sir`.split(/\s+/).filter(Boolean));

/** Lower-case words of four letters or more, with a plural "s" taken off. */
function wordsOf(text) {
  const out = [];
  for (const raw of String(text).toLowerCase().replace(/[’']/g, '').match(/[a-z]+/g) || []) {
    if (raw.length < 4) continue;
    out.push(raw.length > 4 && raw.endsWith('s') && !raw.endsWith('ss') ? raw.slice(0, -1) : raw);
  }
  return out;
}

/** Words nearly always written with a capital letter: names of people and places. */
function properNouns(texts) {
  const big = new Map();
  const all = new Map();
  for (const t of texts) {
    for (const raw of String(t).replace(/[’']/g, '').match(/[A-Za-z]+/g) || []) {
      const w = wordsOf(raw)[0];
      if (!w) continue;
      all.set(w, (all.get(w) || 0) + 1);
      if (/^[A-Z][a-z]/.test(raw)) big.set(w, (big.get(w) || 0) + 1);
    }
  }
  return new Set([...big.entries()].filter(([w, n]) => n >= 0.8 * all.get(w)).map(([w]) => w));
}

/**
 * Words that have come up in at least half of the recent replies, most
 * frequent first. Names and the words in `keep` (the player's newest line, the
 * scene, the people present) are left out, since those are meant to recur.
 * Named subjects such as Ashwinter are watched separately, by namedSubjects.
 */
export function wornWords(replies, keep = '', max = 6) {
  const recent = replies.slice(-8);
  if (recent.length < 5) return [];
  const spare = new Set(wordsOf(keep));
  const names = properNouns(recent);
  const inReplies = new Map();
  for (const r of recent) for (const w of new Set(wordsOf(r))) inReplies.set(w, (inReplies.get(w) || 0) + 1);
  const need = Math.ceil(recent.length / 2);
  return [...inReplies.entries()]
    .filter(([w, n]) => n >= need && !ORDINARY.has(w) && !spare.has(w) && !names.has(w))
    .sort((a, b) => b[1] - a[1])
    .slice(0, max)
    .map(([w]) => w);
}

/**
 * Named subjects (events from the lore, such as Ashwinter) that came up in any
 * of the last three replies, so they rest for a while before coming up again.
 * Not counted when the player's newest line raises it.
 */
export function namedSubjects(replies, subjects, newest = '') {
  const said = (text, name) => new RegExp(`\\b${name.replace(/[^\w\s]/g, '.')}\\b`, 'i').test(text);
  return subjects.filter((name) => name && !said(newest, name) && replies.slice(-3).some((r) => said(r, name)));
}

// The storyteller's favourite habit: a hand drifting to a weapon at someone's
// belt without anything being done with it. Finds those sentences in the
// recent replies so the next one can be told, by example, to leave it out.
const WEAPON = /\b(hilt|hilts|dagger|daggers|knife|knives|blade|blades|sword|swords|weapon|weapons|belt|sheath|scabbard|pommel)\b/i;
const REACH = /\b(hand|hands|fingers|fingertips|palm|thumb|grip|gripped|touched|touching|brushed|brushing|rested|resting|rest|drifted|drifting|strayed|moved|tightened|toyed|tapped|curled|hovered|hovering|reached|reaching|fingered|stroked|caressed|played)\b/i;
const USED = /\b(drew|draws|drawn|drawing|unsheathed|slashed|stabbed|cut|thrust|swung|pressed (it|the (blade|point|edge|knife|dagger)))\b/i;

/** Sentences from the recent replies where a hand goes to a weapon and nothing is done with it. */
export function weaponFidgets(replies, max = 3) {
  const found = [];
  for (const r of replies.slice(-4).reverse()) {
    for (const s of String(r).replace(/[“”"]/g, '"').split(/(?<=[.!?])\s+|\n+/)) {
      const narration = s.replace(/"[^"]*"/g, ' ');
      // The player's own hands are the player's business.
      if (/\byour?\b/i.test(narration)) continue;
      if (WEAPON.test(narration) && REACH.test(narration) && !USED.test(narration)) found.push(s.trim());
      if (found.length >= max) return found;
    }
  }
  return found;
}

// Elven names in the style of the lore (Hannarial, Caeleira, Solenyra, Syrel,
// Thalara, Virelyn), with family names made of two words (Duskfall,
// Thorneheart, Shadebloom). No frost, ice, winter or ash in them.
// A name is a first part ending in a consonant, sometimes a linking syllable,
// then an ending that starts with a vowel: Cael + yra, Ser + an + iel.
const START = ['Cael', 'Ith', 'Ser', 'Vael', 'Lir', 'Syl', 'Thal', 'Eir', 'Iss', 'Quel', 'Saer', 'Ves', 'Nael', 'Elor', 'Mir',
  'Cyr', 'Ner', 'Zir', 'Dael', 'Fen', 'Yth', 'Aer', 'Sev', 'Ilm', 'Thir', 'Mael', 'Lor', 'Vyr', 'Orl', 'Hael', 'Tir', 'Sar'];
const LINK = ['an', 'ir', 'el', 'ar', 'en', 'ith', 'or', 'al'];
const HER = ['yra', 'iel', 'elle', 'ith', 'enne', 'isse', 'ara', 'essa', 'eth', 'ia', 'ys', 'aith', 'ine', 'eva', 'yn', 'ira', 'elys', 'ora'];
const HIS = ['ion', 'or', 'as', 'an', 'ian', 'ael', 'en', 'ar', 'uin', 'oth', 'is', 'orn', 'aes', 'ien', 'adan'];
const FAMILY_A = ['Dusk', 'Thorn', 'Shade', 'Grave', 'Night', 'Briar', 'Raven', 'Blood', 'Red', 'Gloom', 'Moon', 'Star', 'Stone',
  'Wind', 'Hollow', 'Silver', 'Fell', 'Mire', 'Wolf', 'Hawk', 'Crow', 'Bramble', 'Ember', 'Vine', 'Rook', 'Sorrow', 'Iron'];
const FAMILY_B = ['fall', 'heart', 'bloom', 'spine', 'shade', 'thorn', 'grove', 'wood', 'song', 'vale', 'brook', 'mourn', 'wing',
  'veil', 'glen', 'root', 'leaf', 'crest', 'hollow', 'whisper', 'march', 'reach'];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

function oneName(endings) {
  const first = pick(START) + (Math.random() < 0.35 ? pick(LINK) : '') + pick(endings);
  let a;
  let b;
  // No Shadeshade, and no Hollowwhisper where the two words run into each other.
  do { a = pick(FAMILY_A); b = pick(FAMILY_B); } while (a.toLowerCase() === b || a.at(-1).toLowerCase() === b[0]);
  return `${first} ${a}${b}`;
}

/** A few fresh names, two for women and two for men, none already in `used`. */
export function freshNames(used = '') {
  const taken = String(used).toLowerCase();
  const names = [];
  for (const endings of [HER, HER, HIS, HIS]) {
    for (let tries = 0; tries < 20; tries++) {
      const n = oneName(endings);
      const first = n.split(' ')[0].toLowerCase();
      if (taken.includes(first) || names.some((x) => x.split(' ')[0].toLowerCase() === first)) continue;
      names.push(n);
      break;
    }
  }
  return names;
}
