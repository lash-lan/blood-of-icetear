// Works out thinner versions of a shape, off to one side so the game never waits.
import { MeshoptSimplifier as M } from './lib/meshopt_simplifier.module.js';

/** Points that stand in the same place count as one, so a seam cannot stop the thinning. */
function weld(pos, idx) {
  const n = pos.length / 3, seen = new Map(), to = new Uint32Array(n);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { const v = pos[i * 3 + c]; if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; }
  const s = 65535 / Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-6);
  for (let i = 0; i < n; i++) {
    const a = Math.round((pos[i * 3] - lo[0]) * s), b = Math.round((pos[i * 3 + 1] - lo[1]) * s), c = Math.round((pos[i * 3 + 2] - lo[2]) * s);
    const k = (a * 65536 + b) * 65536 + c;
    const w = seen.get(k);
    if (w === undefined) { seen.set(k, i); to[i] = i; } else to[i] = w;
  }
  const out = new Uint32Array(idx.length);
  let m = 0;
  for (let i = 0; i < idx.length; i += 3) {
    const a = to[idx[i]], b = to[idx[i + 1]], c = to[idx[i + 2]];
    if (a !== b && b !== c && a !== c) { out[m++] = a; out[m++] = b; out[m++] = c; }
  }
  return out.slice(0, m);
}

onmessage = async (e) => {
  const { id, pos, idx, far, shade } = e.data;
  try {
    await M.ready;
    const cut = (ix, share, err, keep) => {
      const want = Math.max(12, Math.floor(ix.length * share / 3) * 3);
      return M.simplify(ix, pos, 3, want, err, keep)[0];
    };
    const lo = far ? cut(idx, far, 0.02) : null;
    // The open edge of a cloak is most of its shadow. Without LockBorder the
    // thinning eats inward from the hem and the shadow visibly shrinks.
    const sh = shade ? cut(weld(pos, idx), shade, 0.01, ['LockBorder']) : null;
    postMessage({ id, lo, sh });
  } catch (x) { postMessage({ id, bad: String(x) }); }
};
