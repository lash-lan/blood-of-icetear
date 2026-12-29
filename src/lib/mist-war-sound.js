// The Mist War — its noises.
//
// One small file holds every sound, and each is a window on to it. Nothing is
// fetched until a war is actually begun, and nothing plays unless the player
// has touched the page, because no browser allows it and nobody wants it.

const AT = {
  pick: [[0.08, 0.382], [0.532, 0.369]],
  move: [[0.971, 0.825], [1.866, 0.825], [2.761, 0.825]],
  take: [[3.656, 0.759], [4.484, 0.647], [5.201, 0.631]],
  no: [[5.901, 0.39]],
  turn: [[6.361, 0.79]],
  lord: [[7.221, 2.93]],
  tide: [[10.221, 3.4]],
  win: [[13.691, 4.33]],
  lose: [[18.091, 3.214]],
};

let ac = null, buf = null, asked = false, on = true;
try { on = localStorage.getItem('mw:sound') !== 'off'; } catch { /* a private window */ }

export const soundOn = () => on;
export function setSound(v) {
  on = v;
  try { localStorage.setItem('mw:sound', v ? 'on' : 'off'); } catch { /* a private window */ }
  if (v) wakeSound();
}

/** Call from a tap. Safe to call as often as you like. */
export function wakeSound() {
  if (!on) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state === 'suspended') ac.resume();
  } catch { return; }
  if (asked) return;
  asked = true;
  fetch('/mist-war/sounds.mp3')
    .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error('no sound'))))
    .then((b) => ac.decodeAudioData(b))
    .then((b) => { buf = b; })
    .catch(() => { asked = false; });
}

const heard = {};
export function play(name, wait = 0) {
  if (!on || !ac || !buf || !AT[name] || ac.state !== 'running') return;
  const now = ac.currentTime;
  if (now - (heard[name] ?? -9) < 0.06) return;       // two at once is just louder
  heard[name] = now;
  const [at, len] = AT[name][Math.floor(Math.random() * AT[name].length)];
  const s = ac.createBufferSource(), g = ac.createGain();
  s.buffer = buf;
  s.playbackRate.value = 0.96 + Math.random() * 0.08;
  g.gain.value = 0.7;
  s.connect(g).connect(ac.destination);
  s.start(now + wait, at, len);
}
