// The Art tab on the Stories admin page: paint a new picture from words, or
// add pictures and say what to change. The server side is art.js.

const API = '/api/stories/admin/art';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHAPES = [['16:9', 'Wide 16:9, for clips'], ['21:9', 'Extra wide 21:9'], ['3:2', 'Landscape 3:2'], ['1:1', 'Square'], ['2:3', 'Portrait 2:3'], ['9:16', 'Tall 9:16, phone screen']];
const SIZES = [['1K', 'Small, for quick tries'], ['2K', 'Large, for clips'], ['4K', 'Largest, for print']];
const DRAFT = 'boi_art_words';

export function artRoom({ call, myr }) {
  let info = null;        // prices, limits and whether the key is there
  let pictures = [];      // the wall, newest first
  let inputs = [];        // the pictures to start from, in order
  let more = false;
  let shapeChosen = false; // true once the shape was picked by hand
  let polling = false;
  let opened = false;

  const pic = (p, what) => `${API}/${p.id}/${what}`;
  const rm = (usd) => `RM${(usd * myr).toFixed(2)}`;
  const find = (id) => pictures.find((p) => p.id === id);

  // ---- the form ----

  function start() {
    $('#aSize').innerHTML = SIZES.map(([v, t]) => `<option value="${v}" ${v === '2K' ? 'selected' : ''}>${t}</option>`).join('');
    $('#aText').value = localStorage.getItem(DRAFT) || '';
    $('#aText').oninput = () => localStorage.setItem(DRAFT, $('#aText').value);
    $('#aText').addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); go(); } });
    $('#aShape').onchange = () => { shapeChosen = true; };
    $('#aSize').onchange = showPrice;
    $('#aAdd').onclick = () => $('#aFile').click();
    $('#aFile').onchange = async () => {
      const files = [...$('#aFile').files];
      $('#aFile').value = '';
      for (const f of files) await upload(f);
    };
    $('#aGo').onclick = go;
    $('#aMore').onclick = () => load(true);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && opened) poll(); });
    showInputs();
  }

  function showPrice() {
    const btn = $('#aGo');
    const p = info?.prices;
    const cost = p ? p.sizes[$('#aSize').value] + p.perPicture * inputs.length : null;
    btn.textContent = `${inputs.length ? 'Change it' : 'Paint it'}${cost ? ` · about ${rm(cost)}` : ''}`;
  }

  function showInputs() {
    $('#aInputs').innerHTML = inputs.map((p, i) => `<div class="ain"><img src="${esc(p.has_thumb ? pic(p, 'thumb') : pic(p, 'picture'))}" alt="Picture ${i + 1}" /><span>${i + 1}</span>
      <button data-out="${p.id}" aria-label="Remove picture ${i + 1}" title="Remove">×</button></div>`).join('');
    $$('[data-out]', $('#aInputs')).forEach((b) => (b.onclick = () => { inputs = inputs.filter((p) => p.id !== Number(b.dataset.out)); showInputs(); }));
    const n = inputs.length;
    $('#aHelp').textContent = !n ? 'Painting something new. To change a picture or keep a character looking the same, add pictures first.'
      : n === 1 ? 'Say what to change in this picture, or describe a new scene with the same character.'
        : 'Picture 1 is the one being changed. The others are references. Call them "picture 1", "picture 2" and so on in your words.';
    $('#aText').placeholder = n ? 'For example: make it night, with snow falling and blood on her blade…' : 'For example: a lone elven captain on a burning wall at dusk, sword drawn…';
    $('#aLookRow').hidden = n > 0;
    $('#aAdd').hidden = n >= (info?.maxInputs ?? 6);
    // Changing a picture keeps its own shape, unless another was picked.
    const was = $('#aShape').value;
    $('#aShape').innerHTML = (n ? '<option value="auto">Same shape as picture 1</option>' : '') + SHAPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    if (shapeChosen && (was !== 'auto' || n)) $('#aShape').value = was;
    else { shapeChosen = false; $('#aShape').value = n ? 'auto' : '16:9'; }
    showPrice();
  }

  function use(p, alone) {
    if (alone) inputs = [p];
    else if (!inputs.some((x) => x.id === p.id)) {
      if (inputs.length >= (info?.maxInputs ?? 6)) { say(`Use ${info?.maxInputs ?? 6} pictures at most.`); return; }
      inputs.push(p);
    }
    showInputs();
    say('');
    $('#aBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#aText').focus({ preventScroll: true });
  }

  const say = (text) => { $('#aErr').textContent = text; };

  async function go() {
    const btn = $('#aGo');
    const prompt = $('#aText').value.trim();
    if (btn.disabled) return;
    if (!prompt) { say('Say what to paint first.'); $('#aText').focus(); return; }
    btn.disabled = true;
    say('');
    try {
      const { picture } = await call('admin/art', { body: { prompt, shape: $('#aShape').value, size: $('#aSize').value, look: $('#aLook').checked, inputs: inputs.map((p) => p.id) } });
      pictures.unshift(picture);
      showWall();
      poll();
    } catch (e) {
      say(e.message);
    } finally {
      btn.disabled = !info?.ready;
    }
  }

  // ---- pictures from the phone or computer ----

  async function draw(source, edge, quality) {
    const scale = Math.min(1, edge / Math.max(source.width, source.height));
    const cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(source.width * scale));
    cv.height = Math.max(1, Math.round(source.height * scale));
    const ctx = cv.getContext('2d');
    // See-through parts would turn black in a JPEG.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, cv.width, cv.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(source, 0, 0, cv.width, cv.height);
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', quality));
    if (!blob) throw new Error('That picture could not be read.');
    return { blob, width: cv.width, height: cv.height };
  }

  async function upload(file) {
    if (inputs.length >= (info?.maxInputs ?? 6)) return;
    say('Adding the picture…');
    try {
      const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture this browser can read.'); });
      const big = await draw(bmp, 2048, 0.92);
      const form = new FormData();
      form.append('file', big.blob, file.name || 'picture.jpg');
      form.append('width', big.width);
      form.append('height', big.height);
      const { picture } = await call('admin/art/upload', { form });
      await smallCopy(picture, bmp, big.width, big.height);
      pictures.unshift(picture);
      inputs.push(picture);
      showInputs();
      showWall();
      say('');
    } catch (e) {
      say(e.message);
    }
  }

  // A small copy for the wall, so it opens quickly on a phone.
  async function smallCopy(p, source, width, height) {
    try {
      const small = await draw(source, 560, 0.82);
      const form = new FormData();
      form.append('file', small.blob, 'small.jpg');
      form.append('width', width);
      form.append('height', height);
      await call(`admin/art/${p.id}/thumb`, { form });
      Object.assign(p, { has_thumb: true, width, height });
    } catch { /* the wall shows the full picture instead */ }
  }

  async function finishOff(p) {
    if (p.status !== 'done' || p.has_thumb || p.copying) return;
    p.copying = true;
    try {
      const bmp = await createImageBitmap(await (await fetch(pic(p, 'picture'))).blob());
      await smallCopy(p, bmp, bmp.width, bmp.height);
    } catch { /* tried again next time the tab opens */ }
    p.copying = false;
  }

  // ---- the wall ----

  async function load(older) {
    try {
      const data = await call(`admin/art${older && pictures.length ? `?before=${pictures.at(-1).id}` : ''}`);
      info = data;
      more = data.more;
      pictures = older ? pictures.concat(data.pictures) : data.pictures;
      $('#aSetup').hidden = data.ready;
      $('#aGo').disabled = !data.ready;
      $('#aLookText').textContent = data.look;
      $('#aSum').textContent = data.n ? `${data.n} ${data.n === 1 ? 'picture' : 'pictures'}, ${(data.bytes / 1048576).toFixed(0)} MB. About ${rm(data.spent)} spent on painting.` : '';
      showInputs();
      showWall();
      if (!older) credit();
      pictures.filter((p) => p.status === 'done' && !p.has_thumb).slice(0, 6).forEach(finishOff);
      poll();
    } catch (e) {
      $('#aWall').innerHTML = `<p class="err">${esc(e.message)}</p>`;
    }
  }

  async function credit() {
    const r = await call('admin/art/credit').catch(() => null);
    $('#aCredit').textContent = r?.left != null ? `Venice credit left: ${rm(r.left)} (US$${r.left.toFixed(2)})` : r?.error || '';
  }

  function tile(p) {
    const label = p.kind === 'upload' ? 'Uploaded' : p.prompt;
    if (p.status === 'painting') return `<div class="atile wait" data-id="${p.id}"><div><b>${p.inputs.length ? 'Changing it…' : 'Painting…'}</b><small>Up to a minute or so. You can leave this page.</small></div></div>`;
    if (p.status === 'failed') return `<div class="atile bad" data-id="${p.id}"><div><b>Not painted</b><small>${esc(p.error)}</small><span><button data-again="${p.id}">Use these words again</button> <button data-bin="${p.id}">Remove</button></span></div></div>`;
    return `<button class="atile" data-open="${p.id}" title="${esc(label.slice(0, 160))}"><img loading="lazy" src="${esc(pic(p, p.has_thumb ? 'thumb' : 'picture'))}" alt="${esc(label.slice(0, 160))}" />${p.kind === 'upload' ? '<i>Uploaded</i>' : ''}</button>`;
  }

  function showWall() {
    const wall = $('#aWall');
    const shown = pictures.filter((p) => p.status !== 'saving');
    wall.innerHTML = shown.map(tile).join('') || '<p class="muted">Nothing here yet. Your pictures will appear here.</p>';
    $('#aMore').hidden = !more;
    $$('[data-open]', wall).forEach((b) => (b.onclick = () => openPicture(find(Number(b.dataset.open)))));
    $$('[data-again]', wall).forEach((b) => (b.onclick = () => again(find(Number(b.dataset.again)))));
    $$('[data-bin]', wall).forEach((b) => (b.onclick = () => bin(find(Number(b.dataset.bin)))));
  }

  // Put a picture's words, settings and starting pictures back in the form.
  function again(p) {
    $('#aText').value = p.prompt;
    localStorage.setItem(DRAFT, p.prompt);
    inputs = p.inputs.map(find).filter((x) => x?.status === 'done');
    const lost = p.inputs.length - inputs.length;
    showInputs();
    if (p.shape) { $('#aShape').value = p.shape; shapeChosen = p.shape !== 'auto'; }
    if (!$('#aShape').value) $('#aShape').value = '16:9';
    if (p.size) $('#aSize').value = p.size;
    $('#aLook').checked = p.look;
    showPrice();
    say(lost ? 'Some of the pictures it started from are no longer on the wall. Add them again if you need them.' : '');
    $('#aBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function bin(p) {
    try {
      await call(`admin/art/${p.id}`, { method: 'DELETE' });
      pictures = pictures.filter((x) => x.id !== p.id);
      inputs = inputs.filter((x) => x.id !== p.id);
      showInputs();
      showWall();
      return true;
    } catch (e) { say(e.message); return false; }
  }

  function openPicture(p) {
    const back = document.activeElement;
    const el = document.createElement('div');
    el.className = 'sheet aview';
    const about = p.kind === 'upload' ? 'Uploaded picture' : `${p.inputs.length ? 'Changed from another picture' : 'Painted from words'}, about ${rm(p.cost)}`;
    el.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="Picture">
      <img src="${esc(pic(p, 'picture'))}" alt="${esc(p.kind === 'upload' ? 'Uploaded picture' : p.prompt.slice(0, 200))}" />
      <p class="muted">${about}${p.width ? ` · ${p.width} by ${p.height}` : ''} · ${new Date(p.created).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
      ${p.kind === 'paint' ? `<p class="awords">${esc(p.prompt)}</p>` : ''}
      <p class="err" data-err></p>
      <div class="actions">
        <button class="btn small ghost" data-do="bin">Delete</button>
        ${p.kind === 'paint' ? '<button class="btn small" data-do="again">Use these words again</button>' : ''}
        <button class="btn small" data-do="add">Add as a reference</button>
        <a class="btn small" style="text-decoration:none;color:inherit" href="${esc(pic(p, 'picture'))}?save=1" download>Download</a>
        <button class="btn small blood" data-do="change">Change this picture</button>
        <button class="btn small" data-do="close">Close</button>
      </div></div>`;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    const close = () => { el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); back?.isConnected && back.focus({ preventScroll: true }); };
    const key = (ev) => { if (ev.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    $('[data-do="close"]', el).focus({ preventScroll: true });
    el.onclick = async (ev) => {
      if (ev.target === el) return close();
      const what = ev.target.closest('[data-do]')?.dataset.do;
      if (!what) return;
      if (what === 'bin') {
        if (!confirm('Delete this picture for good? This cannot be undone.')) return;
        if (await bin(p)) close(); else $('[data-err]', el).textContent = $('#aErr').textContent;
        return;
      }
      close();
      if (what === 'change') use(p, true);
      if (what === 'add') use(p, false);
      if (what === 'again') again(p);
    };
  }

  // While something is being painted, ask every few seconds whether it is done.
  async function poll() {
    if (polling) return;
    polling = true;
    let fails = 0;
    while (!document.hidden && fails < 20) {
      const waiting = pictures.filter((p) => p.status === 'painting');
      if (!waiting.length) break;
      await new Promise((r) => setTimeout(r, 3000));
      let changed = false;
      for (const p of waiting) {
        try {
          const { picture } = await call(`admin/art/${p.id}`);
          fails = 0;
          if (picture.status === 'painting') continue;
          Object.assign(p, picture);
          changed = true;
          finishOff(p);
        } catch { fails++; }
      }
      if (changed) { showWall(); credit(); }
    }
    polling = false;
  }

  start();
  return { open() { opened = true; load(false); } };
}
