// The Mist War — the Captains who play the hosts nobody is sitting at.
//
// A Captain is held to the same fog as a player. Before it thinks at all it
// builds its own board out of what its pieces can see, the ground it has
// walked and the enemies it remembers, and from then on it only ever looks at
// that. It cannot cheat by accident, because the real board is not in the
// room. The self-test checks it anyway.

import {
  idx, cheb, visibleTo, piecesVisibleTo, ghostsOf, legalMoves, sightOf,
  ringOf, tideOf, defOf, submitMove, endTurn, GHOST_LIFE,
} from './mist-war.js';

// What a piece is worth losing. The Lord is not priced, it is the game.
const VALUE = { lord: 1000, herald: 42, warden: 30, seer: 30, outrider: 30, levy: 11, unique: 36 };
const worth = (p) => VALUE[p.role] ?? 20;

// noise    how much it blunders
// caution  how much it minds losing a piece
// hunt     how hard it goes after a Lord it has seen
// ahead    how far it thinks: 0 not at all, 1 what they can do to me next,
//          2 what I can do back, and what I am threatening
// recall   how many rounds it keeps a lost enemy in its reckoning
const SKILL = {
  recruit: { noise: 24, caution: 0.5, hunt: 0.6, ahead: 0, recall: 0 },
  captain: { noise: 8, caution: 1.0, hunt: 1.0, ahead: 1, recall: 0 },
  warlord: { noise: 1.5, caution: 1.0, hunt: 1.3, ahead: 2, recall: 2 },
};

/** The board as this seat knows it. Nothing it could not know is in here. */
function fogged(state, seatIndex, recall) {
  const seat = state.seats[seatIndex];
  const vis = visibleTo(state, seatIndex);
  const seen = piecesVisibleTo(state, seatIndex, vis);
  const ghosts = ghostsOf(state, seatIndex, seen);
  const pieces = seen.map((p) => ({ ...p }));
  for (const g of ghosts) {
    // Only as a threat, and only while the memory is fresh.
    if (g.age > recall || vis[idx(state.size, g.x, g.y)]) continue;
    if (pieces.some((p) => p.x === g.x && p.y === g.y)) continue;
    const def = defOf(state.seats[g.seat], g.role);
    pieces.push({ id: g.id, seat: g.seat, role: g.role, sight: def.sight, move: def.move,
                  traits: def.traits || [], x: g.x, y: g.y, alive: true, ghost: true });
  }
  return {
    vis, ghosts,
    size: state.size,
    round: state.round,
    terrain: state.terrain.map((t, i) => (seat.seen[i] || t === 'deep' ? t : 'open')),
    pieces,
  };
}

/** Make a move on the Captain's own board, look at it, and take it back. */
function trying(know, piece, m, fn) {
  const victim = m.takes ? know.pieces.find((p) => p.id === m.takes) : null;
  const x = piece.x, y = piece.y;
  const dies = !!victim && victim.traits.includes('martyr');
  if (victim) victim.alive = false;
  if (dies) piece.alive = false; else { piece.x = m.x; piece.y = m.y; }
  const out = fn(victim, dies);
  piece.alive = true; piece.x = x; piece.y = y;
  if (victim) victim.alive = true;
  return out;
}

/** The most each side of `seats` could take in one move, best and second best. */
function bestCapture(know, takers) {
  let first = 0, second = 0;
  for (const p of takers) {
    if (!p.alive) continue;
    let mine = 0;
    for (const m of legalMoves(know, p)) {
      if (!m.takes) continue;
      const v = know.pieces.find((q) => q.id === m.takes);
      const w = worth(v) - (v.traits.includes('martyr') ? worth(p) : 0);
      if (w > mine) mine = w;
    }
    if (mine > first) { second = first; first = mine; } else if (mine > second) second = mine;
  }
  return [first, second];
}

/**
 * What the enemy will make of the board as it now stands: the worst they can
 * do to me next, less what I would take back for it. Negative is bad for me.
 */
function reply(know, mine, theirs, ahead) {
  let worst = 0;
  for (const e of theirs) {
    if (!e.alive) continue;
    for (const m of legalMoves(know, e)) {
      if (!m.takes) continue;
      const v = know.pieces.find((p) => p.id === m.takes);
      if (!mine.includes(v)) continue;          // they are welcome to each other
      let loss = worth(v) * (e.ghost ? 0.5 : 1);
      if (v.role !== 'lord') {
        if (v.traits.includes('martyr')) loss -= worth(e);
        else if (ahead >= 2) loss -= trying(know, e, m, () => Math.min(worth(v) + 12, bestCapture(know, mine)[0] * 0.85));
        else if (coveredBy(know, mine, v, m)) loss -= worth(e) * 0.7;
      }
      if (loss > worst) worst = loss;
    }
  }
  return -worst;
}

/** Whether anything of mine other than `v` could answer on that tile. */
function coveredBy(know, mine, v, m) {
  return mine.some((p) => p !== v && p.alive && (p.move.kind === 'slide'
    ? legalMoves(know, p).some((q) => cheb(q.x, q.y, m.x, m.y) <= 1
        && Math.sign(m.x - p.x) === Math.sign(q.x - p.x) && Math.sign(m.y - p.y) === Math.sign(q.y - p.y)
        && p.move.dirs.some(([dx, dy]) => dx === Math.sign(m.x - p.x) && dy === Math.sign(m.y - p.y)))
    : p.move.dirs.some(([dx, dy]) => p.x + dx === m.x && p.y + dy === m.y)));
}

/** How many tiles within two paces of here this host cannot see into. */
function darkNear(state, vis, x, y) {
  let n = 0;
  for (let ty = y - 2; ty <= y + 2; ty++) {
    for (let tx = x - 2; tx <= x + 2; tx++) {
      if (tx < 0 || ty < 0 || tx >= state.size || ty >= state.size) continue;
      const k = idx(state.size, tx, ty);
      if (state.terrain[k] === 'crag' || state.terrain[k] === 'deep') continue;
      if (!vis[k]) n += cheb(x, y, tx, ty) === 1 ? 2 : 1;
    }
  }
  return n;
}

/** The part of the board most worth going to look at: longest unseen, nearest. */
function searchPull(state, seat, x, y, safeRing) {
  const { size } = state;
  let best = 0;
  const fresh = seat.fresh || seat.seen;
  for (let ty = safeRing; ty < size - safeRing; ty++) {
    for (let tx = safeRing; tx < size - safeRing; tx++) {
      const k = idx(size, tx, ty);
      const age = seat.seen[k] ? Math.min(12, state.round - fresh[k]) : 14;
      if (age < 3) continue;
      const v = age * 1.6 - cheb(x, y, tx, ty) * 1.5;
      if (v > best) best = v;
    }
  }
  return best;
}

/**
 * Choose a move for a seat. Returns {piece, x, y} or null when the host has
 * nothing legal left to do. `not` is a list of moves already tried and found
 * to be blocked by something in the mist.
 */
export function chooseMove(state, seatIndex, skill = 'captain', random = Math.random, not = []) {
  const cfg = SKILL[skill] || SKILL.captain;
  const seat = state.seats[seatIndex];
  if (!seat || !seat.alive) return null;

  const know = fogged(state, seatIndex, cfg.recall);
  const { vis } = know;
  const mine = know.pieces.filter((p) => p.seat === seatIndex);
  const theirs = know.pieces.filter((p) => p.seat !== seatIndex);
  const myLord = mine.find((p) => p.role === 'lord');
  const now = cfg.ahead ? reply(know, mine, theirs, cfg.ahead) : 0;
  const lordInDanger = !!myLord && theirs.some((e) =>
    legalMoves(know, e).some((m) => m.x === myLord.x && m.y === myLord.y));

  // Everything it knows of the enemy: what it can see, and what it remembers.
  const known = [
    ...theirs.filter((e) => !e.ghost).map((e) => ({ x: e.x, y: e.y, role: e.role, sure: 1 })),
    ...know.ghosts.map((g) => ({ x: g.x, y: g.y, role: g.role, sure: Math.max(0.15, 1 - g.age / GHOST_LIFE) })),
  ];

  const tide = tideOf(state);
  const safeRing = tide ? tide.ring + (tide.rounds <= 3 ? 1 : 0) : (state.tide ? state.tide.ring : 0);

  let best = null, bestScore = -Infinity;

  for (const piece of mine) {
    if (state.extraFor && state.extraFor !== piece.id) continue;
    const isLord = piece.role === 'lord';

    for (const m of legalMoves(know, piece)) {
      if (not.some((n) => n.id === piece.id && n.x === m.x && n.y === m.y)) continue;
      const victimOf = m.takes ? know.pieces.find((p) => p.id === m.takes) : null;
      let score = 0;

      // ── taking something ────────────────────────────────────────────────
      if (victimOf && !victimOf.ghost) {
        score += worth(victimOf) * 1.6 + 4;
        if (victimOf.traits.includes('martyr')) score -= worth(piece) * 1.4;
        if (victimOf.role === 'lord') score += 4000;
      }

      // ── what it leaves behind ───────────────────────────────────────────
      if (cfg.ahead) {
        score += trying(know, piece, m, (victim, dies) => {
          let s = reply(know, mine, theirs, cfg.ahead);
          s = s < -500 ? s * 3 : (s - now * 0.5) * 1.5 * cfg.caution;
          if (cfg.ahead >= 2 && !dies) {
            // Two threats at once is worth more than one, because only one of
            // them can be answered.
            const [one, two] = bestCapture(know, [piece]);
            const [all] = bestCapture(know, mine);
            s += Math.min(one, 60) * 0.2 + Math.min(two, 60) * 0.5 + (all >= 1000 ? 18 : 0);
          }
          return s;
        });
      } else if (theirs.some((e) => cheb(e.x, e.y, m.x, m.y) === 1)) {
        score -= worth(piece) * cfg.caution * (isLord ? 0.12 : 0.6);
      }

      // ── ground ──────────────────────────────────────────────────────────
      const ground = know.terrain[idx(know.size, m.x, m.y)];
      const from = know.terrain[idx(know.size, piece.x, piece.y)];
      if (ground === 'shrine') score += isLord ? 10 : 24;
      if (from === 'shrine' && !victimOf) score -= isLord ? 6 : 20;   // do not wander off one
      if (ground === 'wood' && piece.traits.includes('hidden')) score += 8;
      if (ground === 'mistwell') score -= 9;            // blind, and easily surrounded
      if (isLord && ground === 'wood') score += 5;      // a Lord likes cover

      // ── the edge going under ────────────────────────────────────────────
      if (tide) {
        const here = ringOf(know.size, piece.x, piece.y);
        const there = ringOf(know.size, m.x, m.y);
        const urgency = Math.max(0, 6 - tide.rounds) / 5;      // 0 far off, 1 next round
        // Whatever is still out there when it goes is gone.
        if (here <= tide.ring && there > tide.ring) score += urgency * (isLord ? 60 : worth(piece) * 1.2 + 6);
        else if (here > tide.ring && there <= tide.ring && !victimOf) score -= urgency * worth(piece) + 6;
      }

      // ── closing on the enemy, or keeping away from them ─────────────────
      if (known.length) {
        let pull = 0, nearest = Infinity;
        for (const e of known) {
          const d = cheb(m.x, m.y, e.x, e.y);
          nearest = Math.min(nearest, d / e.sure);
          const prize = e.role === 'lord' ? 5.2 * cfg.hunt : 1.1;
          pull = Math.max(pull, prize * e.sure * (know.size - d));
        }
        if (isLord) score += Math.min(nearest, 5) * 2.2 * cfg.caution;
        else score += pull;
      } else if (!isLord) {
        // Nobody in sight or in mind: go and look where it has been longest
        // since anybody looked, and send the pieces that see best.
        score += searchPull(state, seat, m.x, m.y, safeRing);
        score += sightOf(state, piece) * 0.6;
      }

      // ── the Lord, and those who guard it ────────────────────────────────
      if (isLord) {
        // Nine Lords in ten used to die the same way: by strolling into the
        // fog and meeting somebody. A Lord stays home unless it is threatened
        // or the ground under it is going, and then it goes where it can see.
        score -= darkNear(state, vis, m.x, m.y) * 4 * cfg.caution;
        const leaving = tide && ringOf(know.size, piece.x, piece.y) <= tide.ring && tide.rounds <= 4;
        if (!lordInDanger && !leaving) score -= 45 * cfg.caution;
      } else if (myLord) {
        const d = cheb(m.x, m.y, myLord.x, myLord.y);
        const far = Math.floor(know.size / 2) + 1;
        if (d > far) score -= (d - far) * 0.8;
        if (cfg.ahead && d > 1 && !victimOf && cheb(piece.x, piece.y, myLord.x, myLord.y) === 1) {
          // Do not strip the last of the guard off it.
          const guard = mine.filter((q) => q.role !== 'lord' && cheb(q.x, q.y, myLord.x, myLord.y) === 1).length;
          if (guard <= 2) score -= (3 - guard) * 14 * cfg.caution;
        }
      }

      score += (random() - 0.5) * cfg.noise;

      if (score > bestScore) { bestScore = score; best = { id: piece.id, x: m.x, y: m.y }; }
    }
  }
  if (!best) return null;
  return { piece: state.pieces.find((p) => p.id === best.id), x: best.x, y: best.y };
}

/**
 * Let the Captain whose turn it is make one move. It aims into the same dark a
 * player does, so a move may be stopped short, or turn out to be no move at
 * all, in which case it thinks again rather than losing the turn.
 */
export function playCaptain(state, skill = 'captain', random = Math.random) {
  const not = [];
  for (let tries = 0; tries < 6; tries++) {
    const move = chooseMove(state, state.turn, skill, random, not);
    if (!move) break;
    const out = submitMove(state, state.turn, move.piece.id, move.x, move.y);
    if (out.ok) return out;
    not.push({ id: move.piece.id, x: move.x, y: move.y });
  }
  endTurn(state);
  return null;
}

export const SKILLS = Object.keys(SKILL);
