// The Mist War — the board, as a player sees it.
//
// This file only draws. It is handed a view (what one seat is allowed to
// know, from viewFor in mist-war.js) and never the war itself, so there is
// nothing here that could show a player something they should not see.
//
// THREE SHEETS OF GLASS
//
//   1. the war map: parchment, inked ground, and the coins standing on it
//   2. the mist, drawn by the graphics chip so it can roll without costing
//   3. everything that has to be read through the mist: where a piece may go
//
// Over all three lies a grid of ordinary buttons with nothing painted on
// them. They are what is actually tapped, and what a screen reader reads.
//
// The sheets are only ever as large as the window onto the board. A big board
// on a small phone scrolls under them, so the phone never has to paint the
// part nobody is looking at.

import { TERRAIN, hostById, idx, ringOf, rankName } from './mist-war.js';

const ART = '/images/mist-war/';
const COIN = 168;                 // size of one coin in the coin sheet
const MARK = 160;                 // size of one drawing in the map sheet
const ROW = { rangers: 0, grey: 1, dark: 2, beasts: 3, order: 4 };
const COL = { lord: 0, herald: 1, warden: 2, seer: 3, outrider: 4, levy: 5, unique: 6 };

const load = (src) => new Promise((done) => {
  const i = new Image();
  i.onload = () => done(i);
  i.onerror = () => done(null);
  i.src = src;
});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);
/** A steady number for each tile, so the same wood always has the same trees. */
const dice = (x, y, k = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Where a coin sits in the sheet, for anything on the page that shows one. */
export const coinStyle = (hostId, role) =>
  `background-image:url(${ART}coins.webp);background-size:700% 500%;`
  + `background-position:${(COL[role] / 6) * 100}% ${(ROW[hostId] / 4) * 100}%`;

const VERT = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
uniform sampler2D m;uniform vec2 res,off;uniform float s,T,n,t;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float v(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,r=0.;for(int i=0;i<4;i++){r+=a*v(p);p=p*2.03+vec2(17.3,9.1);a*=.5;}return r;}
void main(){
 vec2 g=(vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/s+off)/T;
 float a=fbm(g*.55+vec2(t*.035,-t*.02));
 float b=fbm(g*1.05+a*1.7+vec2(-t*.05,t*.032));
 vec4 k=texture2D(m,(g+1.+(vec2(a,b)-.47)*.75)/(n+2.));
 float warn=k.b*(.42+.12*sin(t*1.7+g.x+g.y));
 float d=smoothstep(.26,.66,k.r+(b-.47)*.5*step(.02,k.r)+warn*b*1.35);
 vec3 mist=mix(vec3(.13,.17,.22),vec3(.60,.68,.75),clamp(b*b*1.7+a*.22-.1,0.,1.));
 vec3 deep=mix(vec3(.015,.035,.055),vec3(.13,.27,.33),clamp(b*b*1.8-.1,0.,1.));
 vec3 c=mix(mist,deep,k.g);
 gl_FragColor=vec4(c*d,d)*.985;
}`;

/** The mist itself. Returns null where the graphics chip cannot be had. */
function makeMist(canvas) {
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false,
    depth: false, powerPreference: 'low-power' });
  if (!gl) return null;
  const sh = (type, src) => {
    const o = gl.createShader(type);
    gl.shaderSource(o, src); gl.compileShader(o);
    return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const pr = gl.createProgram();
  gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(pr, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(pr, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const u = Object.fromEntries(['res', 'off', 's', 'T', 'n', 't'].map((k) => [k, gl.getUniformLocation(pr, k)]));
  let lost = false;
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; });
  return {
    get lost() { return lost; },
    draw(pix, n, T, sx, sy, scale, time) {
      if (lost) return;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, n + 2, n + 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, pix);
      gl.uniform2f(u.res, canvas.width, canvas.height);
      gl.uniform2f(u.off, sx, sy);
      gl.uniform1f(u.s, scale); gl.uniform1f(u.T, T); gl.uniform1f(u.n, n); gl.uniform1f(u.t, time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
  };
}

/**
 * Put a board on the page.
 * @param {HTMLElement} root   an empty box; the board fills its width
 * @param {{onTile:(x:number,y:number)=>void}} on
 */
export function createBoard(root, on) {
  root.innerHTML = `<div class="mw-view" tabindex="-1"><div class="mw-plane">
      <div class="mw-stick"><canvas class="mw-c mw-map"></canvas><canvas class="mw-c mw-mist"></canvas><canvas class="mw-c mw-top"></canvas></div>
      <div class="mw-grid" role="grid" aria-label="The bridge"></div></div></div>`;
  const $ = (q) => root.querySelector(q);
  const viewEl = $('.mw-view'), plane = $('.mw-plane'), stick = $('.mw-stick'), grid = $('.mw-grid');
  const cMap = $('.mw-map'), cMist = $('.mw-mist'), cTop = $('.mw-top');
  const map = cMap.getContext('2d'), top = cTop.getContext('2d');
  const mist = makeMist(cMist);
  const mist2 = mist ? null : cMist.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');

  let art = {}, ready = false;
  Promise.all(['coins', 'marks', 'field', 'ranks'].map((n) => load(`${ART}${n}.webp`)))
    .then(([coins, marks, field, ranks]) => { art = { coins, marks, field, ranks }; ready = true; groundKey = ''; coinCache.clear(); dirty = true; wake(); });

  let n = 0, T = 48, close = false, dpr = 1;
  let view = null, prev = null;
  let opt = { selected: null, moves: [], reach: [], danger: null };
  let ground = null, groundKey = '';
  let fog = [], want = [];               // per tile: how thick, how deep, how warned
  let anims = new Map();                 // piece id -> where it is coming from
  let fx = [];
  let dirty = true, raf = 0, last = 0, lastMist = 0, onScreen = true;
  const coinCache = new Map();
  const t0 = performance.now();

  // ── size ──────────────────────────────────────────────────────────────────
  function measure(keep) {
    if (!n) return;
    // As tall as the window leaves room for under the top bar, but never so
    // small that a short laptop window turns the coins into buttons.
    const wide = innerWidth > 920, from = root.getBoundingClientRect().top + scrollY;
    const roomy = Math.max(wide ? 500 : 300, innerHeight - from - (wide ? 18 : 84));
    root.closest('.mw-war')?.style.setProperty('--b', `${roomy}px`);
    const W = root.clientWidth;
    if (!W) return;
    const fit = Math.floor(Math.min(W, roomy) / n);
    const mid = keep || [(viewEl.scrollLeft + viewEl.clientWidth / 2) / T, (viewEl.scrollTop + viewEl.clientHeight / 2) / T];
    const near = Math.max(fit, clamp(Math.floor(W / 7.5), 44, 76));
    T = close ? near : Math.max(18, fit);
    root.dataset.zoom = near > fit + 3 ? (close ? 'close' : 'whole') : 'none';
    plane.style.width = plane.style.height = `${n * T}px`;
    viewEl.style.width = `${Math.min(W, n * T)}px`;
    viewEl.style.height = `${Math.min(roomy, n * T)}px`;
    grid.style.gridTemplateColumns = `repeat(${n}, ${T}px)`;
    grid.style.gridAutoRows = `${T}px`;
    dpr = Math.min(2, devicePixelRatio || 1);
    const w = viewEl.clientWidth, h = viewEl.clientHeight;
    stick.style.width = `${w}px`; stick.style.height = `${h}px`;
    for (const c of [cMap, cTop]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    const k = mistScale();
    cMist.width = Math.max(1, Math.round(w * k)); cMist.height = Math.max(1, Math.round(h * k));
    viewEl.scrollLeft = mid[0] * T - w / 2; viewEl.scrollTop = mid[1] * T - h / 2;
    coinCache.clear(); groundKey = ''; dirty = true;
  }
  const mistScale = () => (innerWidth > 920 ? 0.7 : 0.55);
  new ResizeObserver(() => measure()).observe(root);
  viewEl.addEventListener('scroll', () => { dirty = true; }, { passive: true });
  new IntersectionObserver((e) => { onScreen = e[0].isIntersecting; if (onScreen) wake(); }).observe(root);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });

  // ── the buttons ───────────────────────────────────────────────────────────
  let labels = [];
  function build(size) {
    n = size;
    labels = new Array(n * n).fill('');
    grid.innerHTML = '';
    const f = document.createDocumentFragment();
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mw-t'; b.dataset.x = x; b.dataset.y = y;
        b.tabIndex = x + y === 0 ? 0 : -1;
        f.appendChild(b);
      }
    }
    grid.appendChild(f);
    fog = Array.from({ length: n * n }, () => [1, 0, 0]);
    want = Array.from({ length: n * n }, () => [1, 0, 0]);
    anims.clear(); fx = []; prev = null;
  }
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('.mw-t');
    if (b) { roam(b); on.onTile(+b.dataset.x, +b.dataset.y); }
  });
  function roam(b) {
    grid.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1');
    b.tabIndex = 0;
  }
  grid.addEventListener('keydown', (e) => {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    const b = e.target.closest('.mw-t');
    if (!d || !b) return;
    e.preventDefault();
    const x = clamp(+b.dataset.x + d[0], 0, n - 1), y = clamp(+b.dataset.y + d[1], 0, n - 1);
    const to = grid.children[idx(n, x, y)];
    roam(to); to.focus();
  });

  // ── a new state of things ─────────────────────────────────────────────────
  /**
   * Show a view. Returns what changed since the last one, so the page can
   * make the right noise: { moved, took, lost, tide }.
   */
  function show(next, options = {}) {
    if (next.size !== n || options.fresh) { build(next.size); measure([n / 2, n / 2]); }
    prev = options.fresh ? null : view;
    view = next;
    const now = performance.now();
    const did = { moved: 0, took: null, lost: 0, tide: false };

    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0, deep = view.terrain[i] === 'deep';
      const ring = view.tide && tideRounds() !== null && tideRounds() <= 3 && ringOf(n, x, y) === view.tide.ring;
      want[i] = [deep ? 1 : view.lit[i] ? 0 : view.known[i] ? 0.16 : 0.95, deep ? 1 : 0,
        ring && !deep ? (tideRounds() <= 1 ? 1 : 0.62) : 0];
      if (deep && prev && prev.terrain[i] !== 'deep') did.tide = true;
      if (!prev) fog[i] = [...want[i]];
    }

    if (prev) {
      const was = new Map(prev.pieces.map((p) => [p.id, p]));
      const is = new Map(view.pieces.map((p) => [p.id, p]));
      const quick = calm.matches;
      for (const p of view.pieces) {
        const w = was.get(p.id);
        if (w && (w.x !== p.x || w.y !== p.y)) {
          did.moved += 1;
          const far = Math.hypot(w.x - p.x, w.y - p.y);
          if (!quick) anims.set(p.id, { x: w.x, y: w.y, t: now, d: 170 + 60 * Math.min(6, far), hop: p.move.kind === 'jump' });
        } else if (!w && !quick) {
          anims.set(p.id, { x: p.x, y: p.y, t: now, d: 260, rise: true });
        }
      }
      for (const w of prev.pieces) {
        if (is.has(w.id)) continue;
        const taker = view.pieces.find((p) => p.x === w.x && p.y === w.y);
        const seatOut = prev.seats[w.seat].alive && !view.seats[w.seat].alive;
        const at = taker && anims.get(taker.id) ? anims.get(taker.id).d * 0.8 : 0;
        if (taker || seatOut || view.terrain[idx(n, w.x, w.y)] === 'deep') {
          if (taker) did.took = w;
          did.lost += w.seat === view.you ? 1 : 0;
          if (!quick) fx.push({ kind: 'fall', p: w, seat: prev.seats[w.seat], t: now + at, d: 620 });
          if (!quick && taker) fx.push({ kind: 'burst', x: w.x, y: w.y, t: now + at, d: 520, colour: hostById[prev.seats[w.seat].hostId].colour });
        } else if (!quick) {
          fx.push({ kind: 'fade', p: w, seat: prev.seats[w.seat], t: now, d: 380 });
        }
      }
    }
    Object.assign(opt, { selected: null, moves: [], reach: [], danger: null }, options);
    label();
    dirty = true; wake();
    return did;
  }

  /** Change only what is marked on the board: a choice, not a move. */
  function mark(options) {
    Object.assign(opt, { selected: null, moves: [], reach: [], danger: opt.danger }, options);
    label(); dirty = true; wake();
  }

  const tideRounds = () => (view.tide && view.tide.ring < Math.floor((n - 2) / 2) ? view.tide.next - view.round : null);

  function label() {
    const at = new Map(view.pieces.map((p) => [idx(n, p.x, p.y), p]));
    const go = new Map(opt.moves.map((m) => [idx(n, m.x, m.y), m]));
    const ghosts = new Map((view.ghosts || []).map((g) => [idx(n, g.x, g.y), g]));
    for (let i = 0; i < n * n; i++) {
      const x = i % n, y = (i / n) | 0, p = at.get(i), m = go.get(i), g = ghosts.get(i);
      let s = `${x + 1},${y + 1}. `;
      if (p) {
        const seat = view.seats[p.seat];
        s += `${hostById[seat.hostId].short} ${rankName(seat, p)}.`;
      } else if (g) {
        const seat = view.seats[g.seat];
        s += `${hostById[seat.hostId].short} ${rankName(seat, g)} was last seen here.`;
      } else s += view.known[i] ? `${TERRAIN[view.terrain[i]].name}.` : 'Unseen.';
      if (m) s += m.takes ? ' You may take it.' : ' You may move here.';
      if (labels[i] !== s) { labels[i] = s; grid.children[i].setAttribute('aria-label', s); }
      const c = `mw-t${p ? ' has' : ''}${m ? ' go' : ''}`;
      if (grid.children[i].className !== c) grid.children[i].className = c;
    }
  }

  // ── painting ──────────────────────────────────────────────────────────────
  function paintGround() {
    const key = `${T}|${ready}|${view.terrain.join('').length}|${view.terrain.map((t, i) => (view.known[i] ? t[0] + t[1] : '-')).join('')}`;
    if (key === groundKey && ground) return;
    groundKey = key;
    ground = ground || document.createElement('canvas');
    const k = Math.min(dpr, 2048 / (n * T));
    ground.width = ground.height = Math.round(n * T * k);
    const g = ground.getContext('2d');
    g.setTransform(k, 0, 0, k, 0, 0);
    const S = n * T;
    if (art.field) g.drawImage(art.field, 0, 0, S, S); else { g.fillStyle = '#cdb68c'; g.fillRect(0, 0, S, S); }
    // A map read by candle: warm in the middle, going brown at the edges.
    const v = g.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.75);
    v.addColorStop(0, 'rgba(255,236,190,.10)'); v.addColorStop(1, 'rgba(60,34,14,.42)');
    g.fillStyle = v; g.fillRect(0, 0, S, S);

    const WASH = { wood: '54,84,48', crag: '70,64,60', mistwell: '58,96,120', shrine: '104,72,160' };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const t = view.terrain[idx(n, x, y)];
        if (!view.known[idx(n, x, y)] || !WASH[t]) continue;
        const cx = (x + 0.5) * T, cy = (y + 0.5) * T;
        const w = g.createRadialGradient(cx, cy, T * 0.1, cx, cy, T * 0.86);
        w.addColorStop(0, `rgba(${WASH[t]},${t === 'crag' ? 0.42 : 0.5})`);
        w.addColorStop(0.6, `rgba(${WASH[t]},${t === 'crag' ? 0.32 : 0.34})`);
        w.addColorStop(1, `rgba(${WASH[t]},0)`);
        g.fillStyle = w; g.fillRect((x - 0.5) * T, (y - 0.5) * T, 2 * T, 2 * T);
      }
    }
    g.strokeStyle = 'rgba(52,32,16,.23)'; g.lineWidth = 1;
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const q = Math.round(i * T) + 0.5;
      g.moveTo(q, 0); g.lineTo(q, S); g.moveTo(0, q); g.lineTo(S, q);
    }
    g.stroke();
    if (!art.marks) return;
    const put = (i, cx, by, size, flip) => {
      g.save(); g.translate(cx, by); if (flip) g.scale(-1, 1);
      g.drawImage(art.marks, i * MARK, 0, MARK, MARK, -size / 2, -size, size, size); g.restore();
    };
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = idx(n, x, y), t = view.terrain[i];
        if (!view.known[i]) continue;
        const cx = (x + 0.5) * T, by = (y + 1) * T, r = dice(x, y);
        if (t === 'wood') put(r < 0.45 ? 0 : r < 0.8 ? 1 : 2, cx + (r - 0.5) * T * 0.1, by - T * 0.03, T * (1.0 + dice(x, y, 2) * 0.12), dice(x, y, 1) < 0.5);
        else if (t === 'crag') put(r < 0.4 ? 3 : r < 0.72 ? 4 : 5, cx, by - T * 0.02, T * 1.08, dice(x, y, 1) < 0.5);
        else if (t === 'shrine') put(6, cx, by - T * 0.06, T * 0.92, false);
        else if (t === 'mistwell') put(7, cx, by - T * 0.05, T * 0.9, r < 0.5);
      }
    }
  }

  /** One coin, struck once at this size and then reused. */
  function coin(hostId, role) {
    const key = `${hostId}${role}`;
    let c = coinCache.get(key);
    if (c) return c;
    const h = hostById[hostId], lord = role === 'lord';
    const R = T * (lord ? 0.45 : role === 'levy' ? 0.36 : 0.405), box = Math.ceil(T * 1.3);
    c = document.createElement('canvas');
    c.width = c.height = Math.round(box * dpr);
    const g = c.getContext('2d');
    g.scale(dpr, dpr); g.translate(box / 2, box / 2);
    g.save(); g.shadowColor = 'rgba(20,8,0,.75)'; g.shadowBlur = T * 0.1; g.shadowOffsetY = T * 0.05;
    if (lord) {
      // A Lord's coin has a toothed edge, so it can be found at a glance
      // without knowing anybody's face.
      g.beginPath();
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 - Math.PI / 2, q = R * (i % 2 ? 1.0 : 1.17);
        g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
      }
      g.closePath();
    } else { g.beginPath(); g.arc(0, 0, R, 0, 7); }
    g.fillStyle = '#1d120a'; g.fill(); g.restore();
    const rim = g.createLinearGradient(0, -R, 0, R);
    rim.addColorStop(0, mix(h.colour, '#ffffff', 0.42)); rim.addColorStop(0.5, h.colour); rim.addColorStop(1, mix(h.colour, '#000000', 0.45));
    if (lord) {
      g.beginPath();
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2 - Math.PI / 2, q = R * (i % 2 ? 0.95 : 1.1);
        g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * q, Math.sin(a) * q);
      }
      g.closePath();
    } else { g.beginPath(); g.arc(0, 0, R * 0.955, 0, 7); }
    g.fillStyle = rim; g.fill();
    const r = R * 0.79;
    g.beginPath(); g.arc(0, 0, r + T * 0.018, 0, 7); g.fillStyle = '#1d120a'; g.fill();
    g.save(); g.beginPath(); g.arc(0, 0, r, 0, 7); g.clip();
    if (art.coins) {
      g.imageSmoothingQuality = 'high';
      g.drawImage(art.coins, COL[role] * COIN, ROW[hostId] * COIN, COIN, COIN, -r, -r, 2 * r, 2 * r);
      g.fillStyle = h.colour; g.globalAlpha = 0.13; g.fillRect(-r, -r, 2 * r, 2 * r);
    } else { g.fillStyle = '#d9c293'; g.fillRect(-r, -r, 2 * r, 2 * r); }
    g.restore();
    // What it is, on a small seal, for anyone who thinks in chess pieces.
    if (art.ranks && T >= 30) {
      const q = T * 0.135, x = R * 0.72, y = R * 0.72;
      g.beginPath(); g.arc(x, y, q + T * 0.022, 0, 7); g.fillStyle = '#1d120a'; g.fill();
      g.beginPath(); g.arc(x, y, q, 0, 7); g.fillStyle = mix(h.colour, '#000000', 0.38); g.fill();
      g.drawImage(art.ranks, COL[role] * 72, 0, 72, 72, x - q * 0.92, y - q * 0.95, q * 1.84, q * 1.84);
    }
    coinCache.set(key, c);
    return c;
  }

  function putCoin(g, seat, role, x, y, { a = 1, s = 1, lift = 0 } = {}) {
    const c = coin(seat.hostId, role), b = c.width / dpr;
    g.globalAlpha = a;
    g.drawImage(c, (x + 0.5) * T - (b * s) / 2, (y + 0.5) * T - (b * s) / 2 - lift, b * s, b * s);
    g.globalAlpha = 1;
  }

  function paintMap(now) {
    paintGround();
    const sx = viewEl.scrollLeft, sy = viewEl.scrollTop;
    map.setTransform(dpr, 0, 0, dpr, 0, 0);
    map.fillStyle = '#0a0d11'; map.fillRect(0, 0, cMap.width, cMap.height);
    map.translate(-sx, -sy);
    map.drawImage(ground, 0, 0, n * T, n * T);
    // Ground that is only remembered goes cold.
    for (let i = 0; i < n * n; i++) {
      const dim = view.known[i] && !view.lit[i] && view.terrain[i] !== 'deep' ? 0.34 : 0;
      if (dim) { map.fillStyle = `rgba(16,24,40,${dim})`; map.fillRect((i % n) * T, ((i / n) | 0) * T, T + 0.5, T + 0.5); }
    }
    for (const g of view.ghosts || []) {
      putCoin(map, view.seats[g.seat], g.role, g.x, g.y, { a: clamp(0.5 - g.age * 0.045, 0.16, 0.5), s: 0.9 });
    }
    const list = [...view.pieces].sort((a, b) => (anims.has(a.id) - anims.has(b.id)) || a.y - b.y);
    for (const f of fx) {
      if (f.kind === 'burst') continue;
      const t = clamp((now - f.t) / f.d, 0, 1);
      if (f.kind === 'fade') putCoin(map, f.seat, f.p.role, f.p.x, f.p.y, { a: 1 - t });
      else putCoin(map, f.seat, f.p.role, f.p.x + t * 0.25, f.p.y + t * t * 0.35, { a: 1 - t, s: 1 - t * 0.35 });
    }
    for (const p of list) {
      const a = anims.get(p.id);
      let x = p.x, y = p.y, o = {};
      if (a) {
        const t = clamp((now - a.t) / a.d, 0, 1), e = ease(t);
        if (a.rise) o = { a: e, s: 0.8 + 0.2 * e };
        else {
          x = a.x + (p.x - a.x) * e; y = a.y + (p.y - a.y) * e;
          const up = Math.sin(Math.PI * t);
          o = { s: 1 + up * (a.hop ? 0.24 : 0.09), lift: up * T * (a.hop ? 0.55 : 0.1) };
        }
        if (t >= 1) anims.delete(p.id);
      }
      if (opt.selected === p.id) o = { ...o, s: (o.s || 1) * 1.08 };
      putCoin(map, view.seats[p.seat], p.role, x, y, o);
    }
  }

  function paintMist(now) {
    const pix = new Uint8Array((n + 2) * (n + 2) * 4);
    for (let y = 0; y < n + 2; y++) {
      for (let x = 0; x < n + 2; x++) {
        const f = fog[idx(n, clamp(x - 1, 0, n - 1), clamp(y - 1, 0, n - 1))], o = (y * (n + 2) + x) * 4;
        pix[o] = f[0] * 255; pix[o + 1] = f[1] * 255; pix[o + 2] = f[2] * 255; pix[o + 3] = 255;
      }
    }
    const sx = viewEl.scrollLeft, sy = viewEl.scrollTop;
    if (mist && !mist.lost) {
      mist.draw(pix, n, T, sx, sy, mistScale(), calm.matches ? 12 : (now - t0) / 1000);
    } else if (mist2) {
      // No graphics chip: a plain soft fog, but still a true one.
      mist2.setTransform(1, 0, 0, 1, 0, 0);
      mist2.clearRect(0, 0, cMist.width, cMist.height);
      const k = mistScale();
      for (let i = 0; i < n * n; i++) {
        const f = fog[i];
        if (f[0] < 0.05) continue;
        mist2.fillStyle = f[1] > 0.5 ? `rgba(8,18,26,${f[0]})` : `rgba(74,90,106,${f[0]})`;
        mist2.fillRect(((i % n) * T - sx) * k, (((i / n) | 0) * T - sy) * k, T * k + 1, T * k + 1);
      }
    }
  }

  function paintTop(now) {
    const sx = viewEl.scrollLeft, sy = viewEl.scrollTop, beat = calm.matches ? 0.5 : 0.5 + 0.5 * Math.sin(now / 260);
    top.setTransform(1, 0, 0, 1, 0, 0);
    top.clearRect(0, 0, cTop.width, cTop.height);
    top.setTransform(dpr, 0, 0, dpr, -sx * dpr, -sy * dpr);

    const left = tideRounds();
    if (left !== null && left <= 3) {
      const q = view.tide.ring * T, S = n * T - 2 * q;
      top.strokeStyle = `rgba(170,220,240,${0.35 + 0.35 * beat})`; top.lineWidth = Math.max(1.5, T * 0.045);
      top.setLineDash([T * 0.3, T * 0.2]);
      top.strokeRect(q + T, q + T, S - 2 * T, S - 2 * T);
      top.setLineDash([]);
    }
    for (const m of opt.reach) {
      top.strokeStyle = 'rgba(200,48,40,.85)'; top.lineWidth = Math.max(1.5, T * 0.05);
      const cx = (m.x + 0.5) * T, cy = (m.y + 0.5) * T, r = T * 0.13;
      top.beginPath(); top.moveTo(cx - r, cy - r); top.lineTo(cx + r, cy + r); top.moveTo(cx + r, cy - r); top.lineTo(cx - r, cy + r); top.stroke();
    }
    for (const m of opt.moves) {
      const cx = (m.x + 0.5) * T, cy = (m.y + 0.5) * T;
      if (m.takes) {
        const r = T * (0.5 + 0.03 * beat);
        top.lineWidth = Math.max(2, T * 0.075); top.strokeStyle = '#c81f1f';
        for (let i = 0; i < 4; i++) { top.beginPath(); top.arc(cx, cy, r, i * Math.PI / 2 + 0.22, i * Math.PI / 2 + 1.35); top.stroke(); }
      } else {
        const dark = !view.known[idx(n, m.x, m.y)];
        top.beginPath(); top.arc(cx, cy, T * 0.15, 0, 7);
        top.fillStyle = dark ? 'rgba(255,214,120,.42)' : 'rgba(255,205,96,.95)'; top.fill();
        top.lineWidth = Math.max(1.2, T * 0.035); top.strokeStyle = 'rgba(40,22,6,.9)'; top.stroke();
      }
    }
    const ringOn = (p, colour, k) => {
      top.beginPath(); top.arc((p.x + 0.5) * T, (p.y + 0.5) * T, T * k, 0, 7);
      top.lineWidth = Math.max(2, T * 0.07); top.strokeStyle = colour; top.stroke();
    };
    const sel = opt.selected && view.pieces.find((p) => p.id === opt.selected);
    if (sel && !anims.has(sel.id)) ringOn(sel, `rgba(255,214,110,${0.7 + 0.3 * beat})`, 0.52);
    const dan = opt.danger && view.pieces.find((p) => p.id === opt.danger);
    if (dan && !anims.has(dan.id)) ringOn(dan, `rgba(226,40,30,${0.35 + 0.6 * beat})`, 0.56 + 0.03 * beat);

    for (const f of fx) {
      if (f.kind !== 'burst' || now < f.t) continue;
      const t = clamp((now - f.t) / f.d, 0, 1), cx = (f.x + 0.5) * T, cy = (f.y + 0.5) * T;
      top.globalAlpha = 1 - t;
      top.lineWidth = T * 0.09 * (1 - t) + 1; top.strokeStyle = '#fff2cf';
      top.beginPath(); top.arc(cx, cy, T * (0.35 + 0.5 * ease(t)), 0, 7); top.stroke();
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * 6.283 + dice(f.x, f.y, i), q = T * (0.3 + (0.45 + 0.5 * dice(i, f.x)) * (1 - (1 - t) ** 2));
        top.beginPath(); top.arc(cx + Math.cos(a) * q, cy + Math.sin(a) * q, T * 0.06 * (1 - t) + 0.5, 0, 7);
        top.fillStyle = i % 3 ? '#2a130c' : f.colour; top.fill();
      }
      top.globalAlpha = 1;
    }
  }

  // ── the clock ─────────────────────────────────────────────────────────────
  // The map is only painted again when something on it has changed. The mist
  // rolls at half speed, and nothing at all runs when nobody is looking.
  function frame(now) {
    raf = 0;
    if (!view || !n || !onScreen || document.hidden || !viewEl.clientWidth) return;
    const dt = Math.min(100, now - last); last = now;
    fx = fx.filter((f) => now < f.t + f.d);
    const live = anims.size > 0 || fx.length > 0;
    let rolling = false;
    const k = calm.matches ? 1 : 1 - Math.exp(-dt / 260);
    for (let i = 0; i < fog.length; i++) {
      for (let c = 0; c < 3; c++) {
        const d = want[i][c] - fog[i][c];
        if (Math.abs(d) > 0.004) { fog[i][c] += d * k; rolling = true; } else fog[i][c] = want[i][c];
      }
    }
    if (live || dirty) { paintMap(now); wasLive = live; } else if (wasLive) { paintMap(now); wasLive = false; }
    if (dirty || rolling || now - lastMist > 32) { paintMist(now); lastMist = now; }
    const marks = opt.moves.length || opt.selected || opt.danger || opt.reach.length || (tideRounds() ?? 9) <= 3;
    if (dirty || live || marks || hadMarks) { paintTop(now); hadMarks = !!marks || live; }
    dirty = false;
    if (!calm.matches || live || rolling) wake();
  }
  let wasLive = false, hadMarks = false;
  function wake() { if (!raf) raf = requestAnimationFrame(frame); }

  return {
    show, mark,
    el: viewEl,
    get tile() { return T; },
    /** How long until everything on the board has finished moving. */
    busy() {
      const now = performance.now();
      return Math.max(0, ...[...anims.values()].map((a) => a.t + a.d - now), ...fx.map((f) => f.t + f.d * 0.6 - now));
    },
    zoom(on2) { close = on2 === undefined ? !close : on2; measure(); wake(); return close; },
    /** Bring a tile to the middle of the window, if it is not there already. */
    look(x, y, smooth = true) {
      const w = viewEl.clientWidth, h = viewEl.clientHeight;
      const l = (x + 0.5) * T - w / 2, u = (y + 0.5) * T - h / 2;
      const px = (x + 0.5) * T - viewEl.scrollLeft, py = (y + 0.5) * T - viewEl.scrollTop;
      if (smooth && px > T * 1.4 && py > T * 1.4 && px < w - T * 1.4 && py < h - T * 1.4) return;
      viewEl.scrollTo({ left: l, top: u, behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
    },
    remeasure: () => { measure(); wake(); },
  };
}

function mix(a, b, k) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const x = p(a), y = p(b);
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * k)).join(',')})`;
}
