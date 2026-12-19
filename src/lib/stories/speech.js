// Speech marks. The storyteller sometimes forgets one, most often the opening
// one: She grabbed your collar. Look at me when I talk to you." The mark at the
// end then has nothing to pair with, and an action reads as if it were spoken.
//
// This puts the missing mark where the talking starts (or stops), by telling
// sentences of narration from sentences of speech. It only ever adds, moves or
// drops speech marks. The words themselves are never touched.
//
// Used twice: by the server on every finished reply before it is saved
// (reply.js), and by the app when it draws the story, so older replies and the
// one being written right now look right too. Nothing here talks to the
// database or a model, so it can be tested on its own.

const TAGS = 'said|says|asked|asks|hissed|hisses|snapped|snaps|muttered|mutters|whispered|whispers|growled|growls|spat|spits|replied|replies|answered|answers|added|adds|continued|continues|murmured|murmurs|barked|barks|sneered|sneers|snarled|snarls|called|shouted|shouts|yelled|screamed|breathed|drawled|purred|laughed|scoffed|demanded|demands|ordered|repeated|warned|sighed|chuckled|admitted|agreed|explained|finished|went on|told you|mused|observed|remarked|noted|commented|echoed|insisted|promised|announced|declared|concluded|offered|suggested|teased|taunted|mocked|cut in|interrupted|pressed|managed|grumbled|cursed|cooed|crooned|rasped|grunted|responded|called out|informed you|reminded you';
const BODY = 'voice|tone|eyes|eye|eyebrow|brow|brows|hand|hands|finger|fingers|fingertips|fingernails|nails|thumb|palm|grip|fist|fists|knuckles|lips|lip|mouth|teeth|jaw|face|gaze|stare|glare|look|smile|smirk|grin|sneer|laugh|expression|breath|breathing|head|hair|shoulder|shoulders|arm|arms|elbow|knee|knees|leg|legs|boot|boots|foot|feet|heel|chest|body|posture|stance|nose|cheek|cheeks|nostrils|tongue|throat|blade|dagger|sword|knife|cloak|chair|steps|footsteps|attention|patience|temper|mood|amusement|anger|words';
const ACTS = 'spoke|began|broke|swept|rode|tore|bent|stood|stepped|leaned|leant|turned|walked|grabbed|seized|caught|pulled|yanked|pushed|shoved|slammed|struck|hit|kicked|punched|slapped|backhanded|drove|dragged|threw|tossed|dropped|let|took|picked|lifted|raised|lowered|held|pressed|gripped|tightened|loosened|released|reached|moved|came|went|crossed|circled|paced|stopped|paused|froze|stared|glared|glanced|looked|watched|studied|eyed|smiled|smirked|grinned|laughed|snorted|scoffed|sneered|frowned|scowled|nodded|shook|tilted|jerked|gestured|pointed|waved|shrugged|sat|rose|knelt|crouched|bent|straightened|folded|set|put|placed|poured|drank|ate|chewed|swallowed|wiped|tapped|drummed|rolled|narrowed|widened|curled|twisted|ran|spun|whirled|swung|drew|sheathed|slid|slipped|brushed|traced|touched|cupped|kissed|bit|spat|hissed|sighed|exhaled|inhaled|breathed|hesitated|flinched|winced|clenched|flexed|snatched|hauled|hooked|wrapped|pinned|forced|shifted|settled|returned|followed|left|led|opened|closed|shut|kept|gave|made|planted|ground|dug|hung|fell|sank|snapped|slowed|waited|handed|flicked|lunged|squeezed|stroked|buried|wrenched|rested|ignored|considered|did not|didn\'t|was|were|had|seemed|felt';
const SEEMS = 'steps|leans|turns|walks|grabs|pulls|pushes|shoves|slams|strikes|kicks|slaps|drags|throws|drops|picks|lifts|raises|lowers|holds|presses|grips|tightens|releases|reaches|moves|crosses|circles|stops|pauses|stares|glares|glances|looks|watches|studies|smiles|smirks|grins|laughs|snorts|scoffs|frowns|nods|shakes|tilts|jerks|gestures|points|shrugs|sits|kneels|crouches|straightens|narrows|rolls|spins|draws|is|has';
const NOT_A_NAME = new Set('the this that these those there then they you your she her his him and but now next not never nobody someone something everyone everything what when where why how who well good maybe perhaps yes just only all any every one two get look come tell give take stand stay sit listen our old new if it its as at in on for from with without after before because while until since human humans elves rangers let each nothing anyone another once again still even here today tomorrow tonight last most more some both either keep pick clean bring show'.split(' '));

// Past tense in -ed, but not "need", "bleed" or "feed".
const ED = '[a-z]+[^e\\W]ed';

const has = (re, s) => re.test(s);
const RE = {
  first: /\b(?:I|I['’](?:m|ll|ve|d)|me|my|mine|myself|we|we['’](?:re|ll|ve|d)|us|our|ours)\b/,
  short: /\b(?:you['’](?:re|ll|ve)|don['’]t|can['’]t|won['’]t|aren['’]t|isn['’]t|doesn['’]t|haven['’]t|hasn['’]t|shouldn['’]t|let['’]s|that['’]s|it['’]s|there['’]s|what['’]s|who['’]s|here['’]s|she['’]s|he['’]s|they['’]re|gonna|wanna|gotta)\b/i,
  youNow: /\b(?:you|your \w+) (?:are|have|will|can|do|need|want|think|know|should|must|may|get|look|smell|sound|seem|like|call|work|belong|owe|deserve|understand|really|still|talk|say|bleed|eat|sleep)\b/i,
  now: /\b(?:is|are|will|has|have|can|does)\b/i,
  order: /^(?:get|stand|look|come|go|take|tell|give|pick|drop|move|stay|sit|kneel|listen|remember|try|keep|put|bring|shut|stop|say|speak|hold|wait|do|be|let|leave|clean|follow|answer|show|run|beg|apologi[sz]e|crawl|bow|swear|prove|finish|start|open|close|eat|drink|wash|scrub|carry|fetch|watch|learn|strip|undress|choose|ask|think|consider|don['’]t|never|next time|now|so|well|good|yes|no|maybe|and|or|but|because|if|again|enough|human|boy|girl|captain|please|welcome|careful|quiet|silence|up|down|out|fine|right|very|too|still|what|why|who|how|when|where|did|does|are|is|can|will|would|could|should|have|has)\b/i,
  address: /(?:^|,\s*)(?:human|boy|girl|little (?:one|human|lord|noble)|squire|captain|pet|fool|idiot)\s*[,.!?]/i,
  // "She stepped closer", "He slowly turned"
  act: new RegExp(`^(?:then |but |and |slowly |suddenly |finally |still |instead,? )?(?:she|he|they)\\s+(?:[a-z]+ly\\s+|just\\s+|only\\s+|finally\\s+|then\\s+)?(?:${ACTS}|${TAGS}|${ED})\\b`, 'i'),
  acts: new RegExp(`^(?:then |but |and |slowly |suddenly |finally |still |instead,? )?(?:she|he|they)\\s+(?:[a-z]+ly\\s+|just\\s+|only\\s+|finally\\s+|then\\s+)?(?:${SEEMS})\\b`, 'i'),
  it: new RegExp(`^it\\s+(?:[a-z]+ly\\s+)?(?:${ACTS}|${ED})\\b`, 'i'),
  // "Taking a step back, she gave a nod", "With that, she turned"
  later: new RegExp(`,\\s+(?:she|he|they)\\s+(?:[a-z]+ly\\s+)?(?:${ACTS}|${TAGS}|${ED})\\b`, 'i'),
  // "Her armour was worn"
  hers: /^(?:her|his|their)\s+[a-z-]+\s+(?:was|were|had)\b/i,
  // "Her voice dropped", "Their eyes met"
  part: new RegExp(`^(?:then |but |and |now |slowly )?(?:her|his|their)\\s+(?:[a-z-]+\\s+){0,2}?(?:${BODY})\\b`, 'i'),
  // "The Ranger laughed"
  the: new RegExp(`^(?:the|a|an|one of the|both|two|another)\\s+(?:[a-z'-]+,?\\s+){1,5}?(?:${ACTS}|${TAGS}|${ED})\\b`, 'i'),
  // "Hannarial stepped", "Hannarial's grip tightened"
  name: new RegExp(`^([A-Z][a-z]{2,})(?:['’]s?\\s+(?:[a-z-]+\\s+){0,2}?(?:${BODY})\\b|(?:\\s+[A-Z][a-z]+)?,?\\s+(?:[a-z]+ly\\s+|finally\\s+|just\\s+|only\\s+)?(?:${ACTS}|${SEEMS}|${TAGS}|${ED})\\b)`),
  // "You hit the floor", "Your nose broke"
  you: /^(?:then |and |before )?(?:you|your [a-z]+(?: [a-z]+)?) (?:could (?:feel|see|hear|taste|smell)|felt|heard|saw|tasted|hit|fell|stumbled|staggered|landed|gasped|choked|coughed|doubled|crashed|slammed|broke|cracked|went|buckled|rang|burned|flew|snapped|were|was|stood|followed|walked|sank|dropped)\b/i,
  // "Blood ran down your chin", "Pain shot through your arm"
  thing: /^(?:blood|pain|air|silence|something|stone|one (?:hand|foot|boot|finger|corner|eyebrow|brow)|the (?:door|room|air|blade|crack|force|impact|blow|pain|wood|others|crowd)|there (?:was|were)|behind|around|across|with a|without (?:a word|warning|looking)|before you could|in (?:one|a) )\b/i,
  // ", she said, her voice low"
  tag: new RegExp(`(?:^|[,.!?…—–-]\\s*|\\s)(?:she|he|they|the [a-z-]+|[A-Z][a-z]{2,}) (?:[a-z]+ly )?(?:${TAGS})\\b`),
};

/** How much a sentence reads like narration (above 0) or like talk (below 0). */
export function narrationScore(sentence) {
  const s = String(sentence).replace(/’/g, "'").trim().replace(/^[*_\s]+/, '');
  if (!/[a-z]/i.test(s)) return 0;
  let n = 0;
  if (has(RE.first, s)) n -= 3;
  if (has(RE.short, s)) n -= 3;
  if (/\?["'”’)*_]*$/.test(s)) n -= 2;
  else if (/!["'”’)*_]*$/.test(s)) n -= 1;
  if (has(RE.youNow, s)) n -= 2;
  if (has(RE.address, s)) n -= 2;
  // "look", "still" and "down" can open a sentence of narration too, so an order only counts a little.
  if (has(RE.order, s)) n -= 2;
  if (has(RE.act, s)) n += 3;
  else if (has(RE.acts, s)) n += 2;
  if (has(RE.it, s)) n += 1;
  if (has(RE.part, s)) n += 3;
  else if (has(RE.hers, s)) n += 2;
  if (has(RE.later, s)) n += 3;
  if (has(RE.the, s)) n += 2;
  if (has(RE.you, s)) n += 3;
  if (has(RE.thing, s)) n += 2;
  const name = s.match(RE.name);
  if (name && !NOT_A_NAME.has(name[1].toLowerCase())) n += has(/^\S+ (?:\S+ )?(?:says|is|has|looks|wants)\b/, s) ? 1 : 3;
  if (has(RE.tag, s)) n += 2;
  // A sentence that carries on in small letters belongs to a "she said" before it.
  if (/^[a-z]/.test(s)) n += 2;
  if (n > 0 && has(RE.now, s) && !has(/\b(?:was|were|had|[a-z]{2,}ed)\b/, s)) n -= 1;
  return n;
}

/** A stretch of text cut into sentences, each with where it starts. */
function sentencesIn(text) {
  const out = [];
  const re = /[\s\S]+?(?:[.!?…]+["'’”)*_]*(?=\s+[^a-z\s]|\s*$)|$)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (!m[0]) break;
    const lead = m[0].match(/^\s*/)[0].length;
    if (m[0].trim()) out.push({ at: m.index + lead, text: m[0].trim() });
  }
  return out;
}

/**
 * The place inside one sentence where narration turns into speech, or (with
 * talkFirst) speech into narration: after a comma, dash or colon, or where a
 * capital letter starts a new thought with no full stop before it. -1 if none.
 */
function turnInside(sentence, talkFirst) {
  let best = -1;
  let score = 3; // both halves together have to be at least this clear
  const re = /[,:;—–]\s+|\s(?=[A-Z])/g;
  let m;
  while ((m = re.exec(sentence)) !== null) {
    const at = m.index + m[0].length;
    // "Nothing wrong, human?" and "nearly threw Captain off" are one thought.
    const word = sentence.slice(at).match(/^[\w'’]+/)?.[0] ?? '';
    if (/^(?:human|boy|girl|squire|captain|pet|little)$/i.test(word)) continue;
    if (/^\s/.test(m[0]) && !talkFirst && !has(RE.order, word) && !has(RE.first, word) && !/^(?:you|your|this|that|there|she|he|they|the|a|it|we)\b/i.test(word)) continue;
    const [a, b] = [narrationScore(sentence.slice(0, m.index)), narrationScore(sentence.slice(at))];
    // The second half starts in small letters, which says nothing here.
    const lower = /^[a-z]/.test(sentence.slice(at)) ? 2 : 0;
    const [left, right] = talkFirst ? [-a, b - (has(RE.tag, sentence.slice(at)) ? 0 : lower)] : [a, -(b - lower)];
    if (left >= (talkFirst ? 0 : 2) && right >= 2 && left + right > score) { best = at; score = left + right; }
  }
  return best;
}

/**
 * Where the talking starts in "narration, then speech", or -1 if nobody talks.
 * afterTalk: someone's speech ends right before this, so it opens with narration.
 */
function talkStarts(text, afterTalk) {
  // Speech that ends in a comma (You dropped the water," she said) was surely said.
  const surely = /,\s*$/.test(text);
  // "She added, This is patience."
  const lead = text.match(SAID_THEN);
  if (lead && !/^\s*["“]/.test(text)) return lead.index + lead[0].length;
  const list = sentencesIn(text);
  if (!list.length) return -1;
  const scores = list.map((s) => narrationScore(s.text));
  // The stretch is narration up to some sentence, and speech from there on.
  // Try every place and keep the one that fits best.
  let best = { k: 0, fit: -Infinity };
  for (let k = 0; k <= list.length; k++) {
    let fit = 0;
    for (let i = 0; i < list.length; i++) fit += i < k ? scores[i] : -scores[i];
    // A mark stands at the end, so something before it was probably said.
    if (k === list.length) fit -= surely ? 50 : 4;
    if (k === 0 && afterTalk) fit -= 5;
    if (fit > best.fit) best = { k, fit };
  }
  // A sentence at the edge may itself turn into talk partway through:
  // "She leaned closer, I'm going to enjoy this."
  for (const i of [best.k - 1, best.k]) {
    if (!list[i] || (i < best.k && best.k < list.length && scores[i] > 1)) continue;
    const turn = turnInside(list[i].text, false);
    if (turn >= 0) return list[i].at + turn;
  }
  return best.k === list.length ? -1 : list[best.k].at;
}

/**
 * Where the talking stops in "speech, then narration": a position, or the full
 * length if it never does. beforeTalk: the next speech opens right after this,
 * so it ends with narration.
 */
function talkStops(text, beforeTalk) {
  // "Get up, she said, her voice flat.": the first bit was said, the rest was not.
  const tag = text.match(THEN_SAID);
  if (tag && tag.index > 0) return tag.index + tag[0].length;
  const list = sentencesIn(text);
  if (!list.length) return 0;
  const scores = list.map((s) => narrationScore(s.text));
  let best = { k: 0, fit: -Infinity };
  for (let k = 0; k <= list.length; k++) {
    let fit = 0;
    for (let i = 0; i < list.length; i++) fit += i < k ? -scores[i] : scores[i];
    // A mark stands at the start, so something after it was probably said.
    if (k === 0) fit -= 4;
    if (k === list.length && beforeTalk) fit -= 3;
    if (fit > best.fit || (fit === best.fit && k > best.k)) best = { k, fit };
  }
  if (best.k <= 1) {
    const turn = turnInside(list[0].text, true);
    if (turn >= 0) return list[0].at + turn;
  }
  if (best.k === list.length) return text.length;
  return list[best.k].at;
}

const WHO = "(?:she|he|they|you|the [a-z-]+(?: [a-z-]+)?|[A-Z][a-z]{2,}(?: [A-Z][a-z]+)?)";
// ", she said", "! Hannarial hissed", ", said the taller one"
const THEN_SAID = new RegExp(`[,.!?…—–-]\\s+(?=(?:${WHO} (?:[a-z]+ly )?(?:${TAGS})|(?:said|asked|replied|muttered|hissed|snapped|called|added|whispered) ${WHO})\\b)`);
// "she added, This is"
const SAID_THEN = new RegExp(`\\b${WHO} (?:[a-z]+ly )?(?:${TAGS})(?: [a-z]+){0,5}(?:, [a-z ]+)?[,:] +(?=[A-Z])`);

// "she said", at the very start
const OPENS_SAID = new RegExp(`^(?:${WHO} (?:[a-z]+ly )?(?:${TAGS})|(?:said|asked|replied|muttered|hissed|snapped|called|added|whispered) ${WHO})\\b`);

const MARKS = /["“”„«»]/g;

/** Put the speech marks of one paragraph right. */
function fixParagraph(p, writing) {
  const marks = [...p.matchAll(MARKS)].map((m) => m.index);
  if (!marks.length) return p;
  const curly = /[“”]/.test(p) && !/"/.test(p);
  const [O, C] = curly ? ['“', '”'] : ['"', '"'];
  // Pieces of the paragraph, in order: { talk, text }.
  const out = [];
  const add = (talk, text) => { if (text) out.push({ talk, text }); };
  let talking = false;
  let from = 0;
  for (let i = 0; i < marks.length; i++) {
    const at = marks[i];
    const [before, after] = [p[at - 1] ?? ' ', p[at + 1] ?? ' '];
    const opens = /[\s([{—–*_-]/.test(before) && !/\s/.test(after);
    const closes = !/\s/.test(before) && /[\s.,;:!?)\]}—–*_-]/.test(after);
    // A mark squeezed between two sentences (on our faces."She pulls out her
    // pipe) could be either. If what follows is an action, nobody starts talking here.
    if (!opens && !closes && !talking && /[.!?…]/.test(before) && i + 1 < marks.length) {
      const next = sentencesIn(p.slice(at + 1, marks[i + 1]));
      if (next.length && next.every((s) => narrationScore(s.text) >= 2)) { add(false, `${p.slice(from, at)} `); from = at + 1; continue; }
    }
    // A closing mark with its space on the wrong side: "Let me be clear, "she
    // growled. It looks like an opening one, but an action follows it.
    if (opens && !closes && talking && /[,.!?…—–-]\s+$/.test(p.slice(from, at))) {
      const next = sentencesIn(p.slice(at + 1, marks[i + 1] ?? p.length));
      // With every mark there, this one is due to close, so a hint is enough.
      // With one missing it might really open, so only ", she said" will do.
      const due = i % 2 === 1 && (writing || marks.length % 2 === 0);
      const said = /,\s+$/.test(p.slice(from, at)) && /^["“”]$/.test(p[at]) && has(OPENS_SAID, p.slice(at + 1));
      if (said || (due && next.length && next.every((s) => narrationScore(s.text) >= 0))) {
        add(true, p.slice(from, at).trimEnd());
        add(false, ' ');
        talking = false;
        from = at + 1;
        continue;
      }
    }
    const open = opens !== closes ? opens : p[at] === '“' ? true : p[at] === '”' ? false : !talking;
    const text = p.slice(from, at);
    // A short quote inside speech: "You call that "work" here?"
    if (open && talking && i + 1 < marks.length) {
      const inside = p.slice(at + 1, marks[i + 1]);
      if (inside.split(/\s+/).length <= 5 && /[\w'’]$/.test(inside) && /^[\s.,;:!?]/.test(p[marks[i + 1] + 1] ?? '') && i + 2 < marks.length) {
        p = `${p.slice(0, at)}'${inside}'${p.slice(marks[i + 1] + 1)}`;
        i++;
        continue;
      }
    }
    if (open && !talking) { add(false, text); talking = true; from = at + 1; } else if (!open && talking) { add(true, text); talking = false; from = at + 1; } else if (open) {
      // Opened twice: the talk before this was never closed.
      const stop = talkStops(text, true);
      add(true, text.slice(0, stop));
      add(false, text.slice(stop));
      if (stop >= text.length && out.length) { out.at(-1).joins = true; }
      from = at + 1;
    } else {
      // Closed, but never opened: find where the talking began.
      let start = talkStarts(text, !!out.at(-1)?.talk);
      if (start >= 0) start += text.slice(start).match(/^[*_]*/)[0].length;
      if (start < 0) add(false, text);
      else { add(false, text.slice(0, start)); add(true, text.slice(start)); }
      from = at + 1;
    }
  }
  const rest = p.slice(from);
  if (!talking) add(false, rest);
  else if (writing) { add(true, rest); out.at(-1).unfinished = true; } else {
    const stop = talkStops(rest);
    add(true, rest.slice(0, stop));
    add(false, rest.slice(stop));
  }

  // Put it back together, with each mark hugging the words it belongs to.
  let text = '';
  let carry = false;
  for (const piece of out) {
    if (!piece.talk) { text += (/[,.!?…—–-]["”]$/.test(text) && /^[a-z]/i.test(piece.text) ? ' ' : '') + piece.text; continue; }
    const [, lead, words, tail] = piece.text.match(/^(\s*)([\s\S]*?)(\s*)$/);
    if (!words) { text += lead + tail; continue; }
    const gap = text && !/\s$/.test(text) ? lead : '';
    if (!carry && !gap && /[.!?…]$/.test(text)) text += ' ';
    text += (carry ? gap || (/\s$/.test(text) ? '' : ' ') : gap + O) + words + (piece.joins || piece.unfinished ? '' : C) + (piece.joins ? '' : tail);
    carry = !!piece.joins;
  }
  return text;
}

/**
 * The same story with its speech marks put right. writing: the reply is still
 * coming in, so speech that has been opened but not closed yet is left alone.
 */
export function fixSpeech(story, { writing = false } = {}) {
  const parts = String(story).split(/(\n+)/);
  const last = parts.length - 1;
  return parts.map((p, i) => (i % 2 ? p : fixParagraph(p, writing && i === last))).join('');
}

/** Whether two versions of a story differ only in their speech marks (and the spaces beside them). */
export const sameWords = (a, b) => [a, b].map((t) => String(t).replace(/["“”„«»']/g, '').replace(/\s+/g, '')).reduce((x, y) => x === y);
