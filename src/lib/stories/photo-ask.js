// Spotting a request for a picture in the player's line.
//
// Anything in brackets that asks to see someone is a request to the app, not
// part of the story: [photo of Hannarial], (show me the captain), [Hannarial].
// Brackets that tell the story, such as "(she hides a picture of her mother)",
// are left alone and go to the storyteller as before.
//
// Plain code with no model behind it, used by the page (to split the line
// before sending it) and by the server (to work out who is meant).

const BRACKETS = /\[([^[\]]{2,400})\]|\(([^()]{2,400})\)|\{([^{}]{2,400})\}/g;

const NOUN = '(?:phot(?:o|os|ograph|ographs)|foto|pics?|pictures?|picutre|pitcure|images?|portraits?|paintings?|drawings?|illustrations?|sketch|artwork|selfie)';
const DESCRIBED = 'a|an|the|one|another|two|some|new|quick|full|half|body|length|full-body|full-length|close|close-up|closeup|up|side|front|back|profile|wide|landscape|upright|small|big|large|nice|good|great|better|different|similar|clear|detailed|realistic|beautiful|pretty|gorgeous|cool|epic|dark|fantasy|painted|character|group|battle|action|happy|smiling|angry|sad|serious|sexy|hot|naked|nude|topless|hd|high|quality|latest|current|last|same|my|your|her|his|their|our';
const POLITE = /^(?:(?:please|pls|plz|hey|hi|ok|okay|now|and|also|then|so|just|quickly|ai|bot|storyteller|request)\b[\s,:]*)+/i;
const WISH = /^(?:(?:can|could|may|will|would)\s+(?:you|i|we)\s+(?:please\s+)?|i(?:['’]?d| would)?\s+(?:want|like|need|love|wish)\s+(?:you\s+)?(?:to\s+)?|i\s+wanna\s+|let(?:['’]?s| me| us)\s+)/i;
const VERB = /^(?:show|see|view|look at|draw|paint|generate|create|make|give|get|send|render|take|have|want|need|display|do)\b\s*/i;
// Doing something with a picture inside the story: "(give her the portrait)".
const STORY_ACT = /^(?:show|see|give|get|send|make|take|have|draw)\s+(?:her|him|them|it)\s+(?:the|my|a|an|this|that|your|his|their)\b|^take\s+(?:the|my|this|that|her|his|their|your)\b/i;
// A picture that is a thing in the story: "(a portrait of the queen hangs there)".
const STORY_THING = /\b(?:hangs?|hung|hanging|falls?|fell|lies|lay|lying|burns?|burned|on the (?:wall|table|desk|floor)|in (?:my|her|his|their) (?:hands?|pocket|pack|bag))\b/i;
// What may follow a name or "her" when someone is asked for: "her in armour".
const AFTER = /^(?:[\s,]+(?:in|with|on|at|as|now|right|again|while|when|standing|sitting|kneeling|lying|fighting|wearing|holding|riding|smiling|from|by|near|before|after|during|please|pls|looks?|without|full|fully|up close|close[- ]up)\b.*)?$/is;

const TITLES = new Set('the a an of king queen lord lady prince princess sir dame captain high baron baroness emperor empress duke duchess count countess general commander master mistress old young elder brother sister father mother doctor ranger warden and house'.split(' '));
export const wordsOf = (t) => String(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]s\b/g, '').match(/[a-z0-9]+(?:['’-][a-z0-9]+)*/g) || [];

/** How many letters apart two words are, or 9 when that is clearly too many. */
function apart(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
const nearly = (a, b) => a[0] === b[0] && b.length >= 5 && apart(a, b) <= (b.length >= 7 ? 2 : 1);

/** The word people call someone by: "Garod" for "Baron Garod Khan". */
export const callName = (name) => wordsOf(name).find((w) => w.length > 2 && !TITLES.has(w)) || '';

/**
 * Which of these people the words name, in the order they come up.
 * people: [{ name, aliases }]. Returns [{ person, at, length }], counted in words.
 */
export function findPeople(text, people) {
  const said = wordsOf(text);
  const found = [];
  const add = (person, at, length) => {
    if (!found.some((f) => f.person === person || (at < f.at + f.length && f.at < at + length))) found.push({ person, at, length });
  };
  const phraseAt = (list) => (list.length ? said.findIndex((_, i) => list.every((w, j) => said[i + j] === w)) : -1);
  // Whole names first, then other names they go by, then the first name alone,
  // and only then a first name with a letter or two wrong.
  const passes = [
    (p) => [wordsOf(p.name)],
    (p) => String(p.aliases || '').split(',').map(wordsOf).filter((w) => w.join('').length > 3),
    (p) => [[callName(p.name)].filter(Boolean)],
  ];
  for (const pass of passes) {
    for (const p of people) for (const list of pass(p)) { const at = phraseAt(list); if (at >= 0) add(p, at, list.length); }
  }
  for (const p of people) {
    const name = callName(p.name);
    const at = name ? said.findIndex((w, i) => nearly(w, name) && !found.some((f) => i >= f.at && i < f.at + f.length)) : -1;
    if (at >= 0) add(p, at, 1);
  }
  // "Solenyra Gravespine" found by her first name also covers the second word.
  for (const f of found) {
    const rest = wordsOf(f.person.name);
    while (said[f.at + f.length] && rest.includes(said[f.at + f.length])) f.length++;
    while (f.at && rest.includes(said[f.at - 1])) { f.at--; f.length++; }
  }
  return found.sort((a, b) => a.at - b.at);
}

/** Whether the words start with someone who can be looked at, and nothing they own: "her", not "her sword". */
function startsWithSomeone(rest, people) {
  const t = rest.replace(/^(?:me|us)\s+/i, '').trim();
  if (!t) return false;
  const pronoun = /^(?:her|him|them|myself|me|us|everyone|everybody|all of (?:us|them)|my character)\b/i.exec(t);
  if (pronoun) return AFTER.test(t.slice(pronoun[0].length));
  if (/^[^\s]+['’]s\b/.test(t)) return false;
  const first = findPeople(t, people)[0];
  if (!first || first.at > 1) return false;
  const tail = t.split(/\s+/).slice(first.at + first.length).join(' ');
  return AFTER.test(tail ? ` ${tail}` : '') || /^(?:and|,|&)\s/i.test(tail);
}

/** Whether what is inside one pair of brackets asks for a picture. bare: a name by itself counts. */
function asksForPicture(inside, people, bare) {
  let t = inside.replace(/\s+/g, ' ').replace(/[\s.!?]+$/, '').trim();
  t = t.replace(POLITE, '').replace(WISH, '').replace(POLITE, '');
  if (!t) return false;
  const noun = new RegExp(`\\b${NOUN}\\b`, 'i').test(t);
  if (noun) {
    if (STORY_ACT.test(t)) return false;
    if (VERB.test(t)) return true;
    // "photo of her", "a new portrait of Hannarial", "Hannarial photo please"
    const first = new RegExp(`^(?:(?:${DESCRIBED})\\s+)*${NOUN}\\b`, 'i').test(t);
    const last = new RegExp(`^(?:[\\p{L}'’-]+\\s+){1,4}${NOUN}(?:\\s+(?:please|pls|plz|now))?$`, 'iu').test(t);
    if (STORY_THING.test(t)) return false;
    return first || (last && startsWithSomeoneNamed(t, people));
  }
  // "what does she look like", "how Hannarial looks right now"
  t = t.replace(/^(?:show|tell)\s+(?:me|us)\s+(?=what|how)/i, '');
  const look = /^(?:what|how)\s+(?:(?:does|do|would|did)\s+)?(.+?)\s+looks?(?:\s+like)?\b/i.exec(t);
  if (look) return /^(?:she|he|they|i|we)$/i.test(look[1]) || findPeople(look[1], people).length > 0;
  // "show me her", "draw Hannarial in her armour"
  const verb = /^(?:show|see|view|draw|paint|generate|create|render|display)\b\s*/i.exec(t);
  if (verb) return !/^show\s+(?:me|us)$/i.test(t) && startsWithSomeone(t.slice(verb[0].length), people);
  // "[Hannarial]", "[Hannarial and Solenyra]"
  if (!bare) return false;
  const left = findPeople(t, people);
  const covered = left.reduce((n, f) => n + f.length, 0);
  return left.length > 0 && wordsOf(t.replace(/\b(?:and|please|pls|now)\b/gi, ' ')).length === covered;
}
// "her photo", "Hannarial's photo", "the captain picture"
const startsWithSomeoneNamed = (t, people) => /^(?:her|his|their|my|our)\b/i.test(t) || findPeople(t, people).length > 0;

/**
 * Split a line into what goes to the storyteller and the pictures it asks for.
 * Returns { rest, asks }, where asks are the words inside the brackets.
 */
export function splitAsks(line, people = []) {
  const text = String(line || '');
  const asks = [];
  const rest = text.replace(BRACKETS, (all, square, round, curly) => {
    const inside = (square ?? round ?? curly).trim();
    const bare = round === undefined || text.trim() === all;
    if (!asksForPicture(inside, people, bare)) return all;
    asks.push(inside.replace(/\s+/g, ' '));
    return ' ';
  });
  if (!asks.length) return { rest: text.trim(), asks };
  const left = rest.replace(/[ \t]{2,}/g, ' ').replace(/ +([.,!?])/g, '$1').replace(/ *\n */g, '\n').trim();
  return { rest: /[\p{L}\p{N}]/u.test(left) ? left : '', asks };
}
