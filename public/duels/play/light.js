// Duels: doing less work for the same picture.
//
// Four things used to be paid for on every frame that nobody could see:
//
//   1. Whole packs of creatures and soldiers who are not there. A pack is one
//      drawing with room for so many, and the ones who are gone were shrunk to
//      nothing but still worked out, bone by bone. Now only as many are drawn
//      as there are.
//   2. Shadows cast from the full shape. A shadow is a dark patch a few
//      hundred dots across, and it was being cut from fifty thousand triangles.
//      Now it is cut from a thinned copy.
//   3. Shadows of trees and rocks standing far outside the patch of ground
//      that shadows are drawn on at all.
//   4. People and beasts across the valley, drawn as finely as the one in
//      front of you. Past a little distance they use a thinned copy too.
//
//   5. A bench is five planks, and each plank was handed to the graphics chip
//      by itself. Things that never move are now joined to their neighbours of
//      the same stuff and handed over together. Every one of them is watched:
//      the moment a joined piece moves, hides or changes, its bundle is undone
//      before the next picture is drawn, and it is never joined again.
//
// The thin copies are made by thin-worker.js while the game is running. Until
// one arrives, and wherever one cannot be made, the full shape is used, so the
// worst this can do is nothing.

export function lighten(E) {
  const { T, R, S, cam, sun, PH } = E;
  const v = new T.Vector3(), m4 = new T.Matrix4();
  const st = { on: true, packs: 0, thinned: 0, asked: 0, skipped: 0 };

  // ── thin copies ───────────────────────────────────────────────────────────
  let worker = null, waiting = new Map(), nextId = 1, queue = [];
  try {
    worker = new Worker(new URL('./thin-worker.js', import.meta.url), { type: 'module' });
    worker.onerror = () => { worker = null; queue = []; };
    worker.onmessage = (e) => { const w = waiting.get(e.data.id); waiting.delete(e.data.id); if (w && !e.data.bad) finish(w, e.data); pump(); };
  } catch { worker = null; }

  /** All the versions live one after another in the same list of corners, and a
      drawing is pointed at the stretch it wants. Nothing is copied twice. */
  function finish(g, { lo, sh }) {
    const ix = g.index;
    if (!ix || g.userData.thin || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return;
    const hi = ix.count, a = lo && lo.length < hi * 0.8 ? lo : null, b = sh && sh.length < hi * 0.8 ? sh : null;
    if (!a && !b) { g.userData.thin = null; return; }
    const big = g.attributes.position.count > 65535;
    const all = new (big ? Uint32Array : Uint16Array)(hi + (a ? a.length : 0) + (b ? b.length : 0));
    all.set(ix.array.subarray(0, hi), 0);
    if (a) all.set(a, hi);
    if (b) all.set(b, hi + (a ? a.length : 0));
    g.setIndex(new T.BufferAttribute(all, 1));
    g.setDrawRange(0, hi);
    g.userData.thin = { hi, lo: a ? [hi, a.length] : null, sh: b ? [hi + (a ? a.length : 0), b.length] : a ? [hi, a.length] : null };
    st.thinned += 1; (st.list ??= []).push([hi / 3, a ? a.length / 3 : 0, b ? b.length / 3 : 0].map(Math.round).join('>'));
  }

  function ask(o) {
    const g = o.geometry;
    if (!g || g.userData.asked) return;
    g.userData.asked = 1;
    const m = [].concat(o.material)[0], p = g.attributes.position;
    if (!g.index || !p || (p.data ? p.data.usage : p.usage) !== T.StaticDrawUsage || g.groups.length > 1 || Array.isArray(o.material)
      || g.morphAttributes.position || m.alphaTest > 0 || m.transparent || g.drawRange.count !== Infinity) return;
    const tris = g.index.count / 3, body = o.isSkinnedMesh || !!g.attributes.aI;
    if (tris < (body ? 1200 : 420)) return;
    const shade = o.castShadow ? (tris > 20000 ? 0.14 : tris > 6000 ? 0.2 : 0.3) : 0;
    const far = body ? (tris > 20000 ? 0.16 : tris > 10000 ? 0.25 : 0.36) : 0;
    if (!shade && !far) return;
    queue.push([g, far, shade]); st.asked += 1;
  }
  function pump() {
    if (!worker || waiting.size || !queue.length) return;
    const [g, far, shade] = queue.shift(), id = nextId++;
    waiting.set(id, g);
    const p = g.attributes.position, n = p.count, pos = new Float32Array(n * 3);
    if (p.isInterleavedBufferAttribute || p.normalized || !(p.array instanceof Float32Array)) for (let i = 0; i < n; i++) { pos[i * 3] = p.getX(i); pos[i * 3 + 1] = p.getY(i); pos[i * 3 + 2] = p.getZ(i); }
    else pos.set(p.array.subarray(0, n * 3));
    const idx = Uint32Array.from(g.index.array);
    worker.postMessage({ id, pos, idx, far, shade }, [pos.buffer, idx.buffer]);
  }

  // ── what is worth looking at, listed again now and then ───────────────────
  let packs = [], bodies = [], fields = [], tick = 0;
  function list() {
    packs = []; bodies = []; fields = [];
    S.traverse((o) => {
      if (!o.isMesh) return;
      if (o.isInstancedMesh) {
        if (o.geometry.attributes.aF) { packs.push(o); o.userData.room ??= o.count; }
        else if (o.castShadow) fields.push(o);
      } else if (o.isSkinnedMesh) bodies.push(o);
      let q = o, seen = true;
      while (q) { if (!q.visible) { seen = false; break; } q = q.parent; }
      if (seen && (o.castShadow || o.isSkinnedMesh || o.geometry.attributes.aI)) ask(o);
    });
    pump();
  }

  /** Everything beyond this counts as far, allowing for how tight the lens is. */
  const FAR = PH ? 9 : 15;
  const seenFrom = (x, y, z) => Math.hypot(x - cam.position.x, y - cam.position.y, z - cam.position.z) * Math.tan(cam.fov * Math.PI / 360) / 0.52;

  function before() {
    if (!st.on) return;
    if (tick++ % 90 === 0) list();
    watchAll();
    tidy();
    for (const m of packs) {
      if (!m.visible) continue;
      const a = m.instanceMatrix.array;
      let n = m.userData.room, near = 1e9;
      while (n > 0) { const o = (n - 1) * 16; if (a[o] || a[o + 1] || a[o + 2]) break; n--; }
      m.count = n;
      for (let i = 0; i < n; i++) { const o = i * 16; if (a[o] || a[o + 1] || a[o + 2]) near = Math.min(near, seenFrom(a[o + 12], a[o + 13], a[o + 14])); }
      m.userData.far = near > FAR;
    }
    for (const b of bodies) {
      const e = b.matrixWorld.elements;
      b.userData.far = seenFrom(e[12], e[13], e[14]) > FAR;
    }
    // Ground that shadows are drawn on is a small square round the player. A
    // wood that stands wholly outside it, seen from the sun, casts nothing.
    if (tick % 6 === 1 && fields.length) {
      const c = sun.shadow.camera;
      sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
      c.position.setFromMatrixPosition(sun.matrixWorld); v.setFromMatrixPosition(sun.target.matrixWorld);
      c.lookAt(v); c.updateMatrixWorld();
      m4.copy(c.matrixWorld).invert();
      const e = m4.elements;
      for (const f of fields) {
        if (!f.visible) continue;
        if (!f.geometry.boundingSphere) f.geometry.computeBoundingSphere();
        const b = f.geometry.boundingSphere, a = f.instanceMatrix.array, reach = b.radius + b.center.length() + 2.5;
        let hit = false;
        for (let i = 0; i < f.count && !hit; i++) {
          const o = i * 16, s = Math.hypot(a[o], a[o + 1], a[o + 2]), x = a[o + 12], y = a[o + 13], z = a[o + 14], r = reach * Math.max(s, Math.hypot(a[o + 4], a[o + 5], a[o + 6]));
          if (!s) continue;
          const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13];
          hit = X > c.left - r && X < c.right + r && Y > c.bottom - r && Y < c.top + r;
        }
        f.userData.dark = !hit;
      }
    }
  }

  // ── things that never move ────────────────────────────────────────────────
  const OFF = 7;                                   // a layer no camera looks at
  const bundles = [], left = new WeakSet(), still = new Map();
  const plain = new Set(['position', 'normal', 'uv', 'color']);
  const same = (o, w) => {
    const a = o.position, b = o.quaternion, c = o.scale;
    return a.x === w[0] && a.y === w[1] && a.z === w[2] && b.x === w[3] && b.y === w[4] && b.z === w[5] && b.w === w[6]
      && c.x === w[7] && c.y === w[8] && c.z === w[9] && o.visible === w[10] && o.parent === w[11] && o.geometry === w[12] && o.material === w[13] && o.castShadow === w[14];
  };
  const note = (o) => [o.position.x, o.position.y, o.position.z, o.quaternion.x, o.quaternion.y, o.quaternion.z, o.quaternion.w,
    o.scale.x, o.scale.y, o.scale.z, o.visible, o.parent, o.geometry, o.material, o.castShadow];

  function fit(o) {
    if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material) || left.has(o) || o.layers.mask !== 1) return false;
    const g = o.geometry, m = o.material;
    if (m.transparent || !m.depthWrite || !m.visible || m.isShaderMaterial || o.customDepthMaterial || g.morphAttributes.position || !g.attributes.position || !g.attributes.normal) return false;
    if (o.onBeforeRender !== T.Object3D.prototype.onBeforeRender || o.frustumCulled === false || g.drawRange.start || (g.drawRange.count !== Infinity && !g.userData.thin)) return false;
    for (const k in g.attributes) if (!plain.has(k) || g.attributes[k].isInstancedBufferAttribute || g.attributes[k].isInterleavedBufferAttribute || g.attributes[k].usage !== T.StaticDrawUsage) return false;
    return (g.index ? g.index.count : g.attributes.position.count) <= 7800;
  }
  /** Everything under one group on the ground, in the order it hangs together. */
  function gather(top) {
    const L = [], chain = [];
    let bad = false;
    (function walk(o, up) {
      if (o.isSkinnedMesh || o.isBone) { bad = true; return; }
      if (!o.visible && o !== top) return;
      const path = o === top ? up : [...up, o];
      if (o !== top && fit(o)) L.push([o, path]);
      for (const c of o.children) walk(c, path);
    }(top, chain));
    return bad ? [] : L;
  }

  function join(top, L) {
    const kinds = new Map();
    for (const [o, path] of L) {
      const k = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder, Object.keys(o.geometry.attributes).sort().join()].join('|');
      if (!kinds.has(k)) kinds.set(k, []);
      kinds.get(k).push([o, path]);
    }
    top.updateMatrixWorld(true);
    const back = new T.Matrix4().copy(top.matrixWorld).invert(), M = new T.Matrix4(), N = new T.Matrix3(), p = new T.Vector3();
    for (const set of kinds.values()) {
      if (set.length < 2) continue;
      let n = 0, c = 0;
      for (const [o] of set) { n += o.geometry.attributes.position.count; c += o.geometry.userData.thin ? o.geometry.userData.thin.hi : o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
      const has = Object.keys(set[0][0].geometry.attributes), A = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), aP: new Float32Array(n * 3), aN: new Float32Array(n * 3) };
      if (has.includes('uv')) A.uv = new Float32Array(n * 2);
      if (has.includes('color')) A.color = new Float32Array(n * 3);
      const ix = new (n > 65535 ? Uint32Array : Uint16Array)(c);
      let at = 0, ci = 0;
      for (const [o] of set) {
        const g = o.geometry, P = g.attributes.position, Q = g.attributes.normal;
        M.multiplyMatrices(back, o.matrixWorld); N.getNormalMatrix(M);
        const flip = M.determinant() < 0;
        for (let i = 0; i < P.count; i++) {
          p.fromBufferAttribute(P, i); p.toArray(A.aP, (at + i) * 3); p.applyMatrix4(M).toArray(A.position, (at + i) * 3);
          p.fromBufferAttribute(Q, i); p.toArray(A.aN, (at + i) * 3); p.applyMatrix3(N).normalize().toArray(A.normal, (at + i) * 3);
          if (A.uv && g.attributes.uv) { A.uv[(at + i) * 2] = g.attributes.uv.getX(i); A.uv[(at + i) * 2 + 1] = g.attributes.uv.getY(i); }
          if (A.color) { A.color[(at + i) * 3] = g.attributes.color.getX(i); A.color[(at + i) * 3 + 1] = g.attributes.color.getY(i); A.color[(at + i) * 3 + 2] = g.attributes.color.getZ(i); }
        }
        const k = g.userData.thin ? g.userData.thin.hi : g.index ? g.index.count : P.count;
        for (let i = 0; i < k; i += 3) {
          const a = g.index ? g.index.getX(i) : i, b = g.index ? g.index.getX(i + 1) : i + 1, d = g.index ? g.index.getX(i + 2) : i + 2;
          ix[ci++] = at + a; ix[ci++] = at + (flip ? d : b); ix[ci++] = at + (flip ? b : d);
        }
        at += P.count;
      }
      const G = new T.BufferGeometry();
      for (const k in A) G.setAttribute(k, new T.BufferAttribute(A[k], k === 'uv' ? 2 : 3));
      G.setIndex(new T.BufferAttribute(ix, 1));
      const o0 = set[0][0], big = new T.Mesh(G, o0.material);
      big.castShadow = o0.castShadow; big.receiveShadow = o0.receiveShadow; big.renderOrder = o0.renderOrder;
      big.userData.bundle = true; left.add(big); G.userData.asked = 1;
      const watch = new Map();
      for (const [o, path] of set) { for (const q of path) if (!watch.has(q)) watch.set(q, note(q)); o.layers.set(OFF); }
      top.add(big);
      bundles.push({ big, watch: [...watch], set: set.map((q) => q[0]), top });
      st.joined = (st.joined || 0) + set.length; st.bundles = bundles.length;
    }
  }
  function undo(b, i) {
    for (const o of b.set) { o.layers.set(0); left.add(o); }
    b.big.removeFromParent(); b.big.geometry.dispose();
    bundles.splice(i, 1); st.undone = (st.undone || 0) + 1; st.joined -= b.set.length; st.bundles = bundles.length;
  }
  function watchAll() {
    for (let i = bundles.length - 1; i >= 0; i--) {
      const b = bundles[i];
      if (!b.top.visible) continue;
      let ok = b.big.parent === b.top;
      for (let k = 0; ok && k < b.watch.length; k++) ok = same(b.watch[k][0], b.watch[k][1]);
      if (!ok) undo(b, i);
    }
  }
  /** One group at a time: look at it, come back later, and join what has not
      stirred in between. Nothing here is worth a stutter. */
  let turn = 0;
  function tidy() { for (let i = 0; i < 8; i++) if (tidyOne()) return; }
  function tidyOne() {
    const top = S.children[turn = (turn + 1) % Math.max(1, S.children.length)];
    if (!top || !top.isGroup || !top.visible || top.children.length < 2 || top.children.length > 400) return false;
    const L = gather(top);
    if (L.length < 2) return false;
    const was = still.get(top), now = L.map(([o]) => [o, note(o)]);
    if (was && was.t < tick - 150) {
      const calm = L.filter(([o]) => { const w = was.L.get(o); return w && same(o, w); });
      still.delete(top);
      if (calm.length > 1) join(top, calm);
    } else if (!was) still.set(top, { t: tick, L: new Map(now) });
    return true;
  }

  // ── choosing, at the moment of drawing ────────────────────────────────────
  const draw = R.renderBufferDirect.bind(R);
  R.renderBufferDirect = function (camera, scene, g, mat, o, group) {
    if (!st.on) return draw(camera, scene, g, mat, o, group);
    const shadow = scene === null;
    if (shadow && o.userData.dark) { st.skipped += 1; return undefined; }
    const t = g.userData.thin, r = t && (shadow ? t.sh : o.userData.far ? t.lo : null);
    if (!r) return draw(camera, scene, g, mat, o, group);
    g.drawRange.start = r[0]; g.drawRange.count = r[1];
    draw(camera, scene, g, mat, o, group);
    g.drawRange.start = 0; g.drawRange.count = t.hi;
    return undefined;
  };

  /** For checking: show the loose pieces instead of the bundles, or the reverse. */
  const split = (loose) => { for (const b of bundles) { b.big.layers.set(loose ? OFF : 0); for (const o of b.set) o.layers.set(loose ? 0 : OFF); } };

  return { before, split, st, get idle() { return !queue.length && !waiting.size; } };
}
