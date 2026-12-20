// The Art tab on the Stories admin page: paint a new picture from words, or
// add pictures and say what to change. The server side is art.js.
//
// Three helpers sit around the painting. Saved characters attach their own
// picture when they are named. The prompt writer turns a rough idea into a
// prompt. The checker lists mistakes in a finished picture, to be fixed, and a
// spot can be circled so the painter knows exactly where to look.

const API = '/api/stories/admin/art';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const SHAPES = [['16:9', 'Wide 16:9, for clips'], ['21:9', 'Extra wide 21:9'], ['3:2', 'Landscape 3:2'], ['1:1', 'Square'], ['2:3', 'Portrait 2:3'], ['9:16', 'Tall 9:16, phone screen']];
const SIZES = [['1K', 'Small, for quick tries'], ['2K', 'Large, for clips'], ['4K', 'Largest, for print']];
const DRAFT = 'boi_art_words';
const WROTE = 'boi_art_wrote';   // { idea, prompt }: the author's words, and what the writer made of them
const NOCHECK = 'boi_art_nocheck';
const GREEN = '#00ff40';        // the circle: a colour these paintings never use
const TITLES = new Set(['captain', 'high', 'queen', 'king', 'lady', 'lord', 'sir', 'baron', 'prince', 'princess', 'emperor', 'empress', 'the', 'old', 'young']);

const wordsOf = (t) => String(t || '').toLowerCase().split(/[^\p{L}\p{N}']+/u).map((w) => w.replace(/'s$|'$/, '')).filter(Boolean);
/** Whether a text names a character, by their whole name or their first. */
function named(text, name) {
  const first = wordsOf(name).find((w) => w.length > 2 && !TITLES.has(w));
  return !!first && wordsOf(text).includes(first);
}
/** Whether a text is still mostly what the prompt writer wrote. */
function stillTheSame(text, wrote) {
  const was = new Set(wordsOf(wrote));
  const now = new Set(wordsOf(text));
  return was.size > 0 && [...was].filter((w) => now.has(w)).length >= was.size * 0.4;
}

export function artRoom({ call, myr }) {
  let info = null;        // prices, limits and whether the key is there
  let pictures = [];      // the wall, newest first
  let inputs = [];        // the pictures to start from, in order
  let more = false;
  let shapeChosen = false; // true once the shape was picked by hand
  let polling = false;
  let opened = false;
  let people = [];        // saved characters: { id, name, look, picture }
  let changing = false;   // picture 1 is being changed, not used for a new scene
  let own = new Set();    // pictures the page attached by itself, because a name was typed
  let refused = new Set(); // and ones that were then taken out by hand
  let idea = '';          // the author's own words, once the writer has turned them into a prompt
  let wrote = '';         // what the writer made of them
  let viewing = null;     // the picture that is open, so its check can be shown when it arrives

  const pic = (p, what) => `${API}/${p.id}/${what}`;
  const rm = (usd) => `RM${(usd * myr).toFixed(2)}`;
  const find = (id) => pictures.find((p) => p.id === id) || people.find((x) => x.picture?.id === id)?.picture;
  const personIn = (p) => people.find((x) => x.picture?.id === p?.id);
  // A new scene, with or without saved characters, rather than a change to picture 1.
  const isScene = () => !inputs.length || (!changing && !!personIn(inputs[0]));
  const most = () => info?.maxInputs ?? 6;

  // ---- the form ----

  function start() {
    $('#aSize').innerHTML = SIZES.map(([v, t]) => `<option value="${v}" ${v === '2K' ? 'selected' : ''}>${t}</option>`).join('');
    $('#aText').value = localStorage.getItem(DRAFT) || '';
    try { ({ idea = '', prompt: wrote = '' } = JSON.parse(localStorage.getItem(WROTE)) || {}); } catch { /* nothing kept */ }
    $('#aText').oninput = typed;
    $('#aWrite').onclick = write;
    $('#aCheck').checked = !localStorage.getItem(NOCHECK);
    $('#aCheck').onchange = () => ($('#aCheck').checked ? localStorage.removeItem(NOCHECK) : localStorage.setItem(NOCHECK, '1'));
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
    btn.textContent = `${isScene() ? 'Paint it' : 'Change it'}${cost ? ` · about ${rm(cost)}` : ''}`;
  }

  // ---- saved characters ----

  function showPeople() {
    $('#aPeople').innerHTML = people.map((x) => `<button class="aperson${inputs.some((p) => p.id === x.picture?.id) ? ' on' : ''}" data-who="${x.id}">${x.picture ? `<span><img src="${esc(pic(x.picture, x.picture.has_thumb ? 'thumb' : 'picture'))}" alt="" /></span>` : ''}${esc(x.name)}</button>`).join('')
      + '<button class="aperson new" data-who="">+ Save a character</button>';
    $$('[data-who]', $('#aPeople')).forEach((b) => (b.onclick = () => openPerson(people.find((x) => x.id === Number(b.dataset.who)) || null)));
    $('#aPeopleHelp').textContent = people.length ? 'Write a character\'s name in your words and their picture is attached by itself.'
      : 'Save a character once, with a picture, and they look the same every time you use their name.';
  }

  // Attach the characters who are named, and let go of the ones who no longer are.
  function attachNamed() {
    const text = `${$('#aText').value}\n${idea}`;
    const before = inputs.map((p) => p.id).join();
    for (const x of people) {
      const p = x.picture;
      if (!p || p.status !== 'done') continue;
      const here = inputs.some((i) => i.id === p.id);
      if (named(text, x.name)) {
        if (!here && !changing && !refused.has(p.id) && inputs.length < most()) { inputs.push(p); own.add(p.id); }
      } else {
        refused.delete(p.id);
        if (here && own.has(p.id)) { inputs = inputs.filter((i) => i.id !== p.id); own.delete(p.id); }
      }
    }
    if (inputs.map((p) => p.id).join() !== before) showInputs();
  }

  function typed() {
    const text = $('#aText').value;
    localStorage.setItem(DRAFT, text);
    // Something new has been written over the writer's prompt.
    if (idea && !stillTheSame(text, wrote)) keepIdea('', '');
    attachNamed();
  }

  function openPerson(x, from) {
    let picture = from || x?.picture || null;
    const el = sheet('Character', `
      <h3>${x ? esc(x.name) : 'Save a character'}</h3>
      <div class="aface"><img alt="" hidden /><div><button class="btn small" data-do="pick">Choose a picture</button><input type="file" accept="image/*" hidden /><p class="muted" style="margin-top:8px;font-size:13px">One clear picture of them alone, head to toe, works best. A painted character, never a photo of a real person.</p></div></div>
      <label for="pName">Name</label><input type="text" id="pName" maxlength="60" value="${esc(x?.name || '')}" placeholder="For example: Hannarial Icetear" />
      <label for="pLook">What they look like</label><textarea id="pLook" rows="6" maxlength="1200" placeholder="Leave this empty and it is written for you from the picture.">${esc(x?.look || '')}</textarea>
      <p class="err" data-err role="status"></p>
      <div class="actions">
        ${x ? '<button class="btn small ghost" data-do="drop">Remove from characters</button><button class="btn small" data-do="use">Use in this picture</button>' : ''}
        <button class="btn small" data-do="close">Close</button>
        <button class="btn small blood" data-do="save">Save</button>
      </div>`);
    const tell = (t) => { if (el.isConnected) $('[data-err]', el).textContent = t; };
    const img = $('.aface img', el);
    const showFace = () => { img.hidden = !picture; if (picture) img.src = pic(picture, picture.has_thumb ? 'thumb' : 'picture'); $('[data-do="pick"]', el).textContent = picture ? 'Choose another picture' : 'Choose a picture'; };
    showFace();
    const file = $('input[type=file]', el);
    file.onchange = async () => {
      const f = file.files[0];
      file.value = '';
      if (!f) return;
      tell('Adding the picture…');
      try { picture = await addFile(f); showFace(); tell(''); } catch (e) { tell(e.message); }
    };
    el.act = async (what, btn) => {
      if (what === 'pick') return file.click();
      if (what === 'use') { el.close(); return use(x.picture, false); }
      if (what === 'drop') {
        if (!confirm(`Remove ${x.name} from your characters? The picture stays on the wall.`)) return;
        try {
          await call(`admin/art/people/${x.id}`, { method: 'DELETE' });
          people = people.filter((y) => y.id !== x.id);
          inputs = inputs.filter((p) => !(p.id === x.picture?.id && own.has(p.id)));
          showInputs();
          el.close();
        } catch (e) { tell(e.message); }
        return;
      }
      if (what !== 'save') return;
      const name = $('#pName', el).value.trim();
      const look = $('#pLook', el).value.trim();
      if (!picture) return tell('Choose a picture of them first.');
      if (!name) { $('#pName', el).focus(); return tell('Give them a name.'); }
      btn.disabled = true;
      tell(look ? 'Saving…' : 'Saving, and writing down what they look like. This takes a few seconds…');
      try {
        const r = await call('admin/art/people', { body: { id: x?.id, name, look, artId: picture.id } });
        const old = x?.picture?.id;
        x = r.person;
        if (old && old !== x.picture.id) { inputs = inputs.filter((p) => p.id !== old); own.delete(old); }
        people = people.filter((y) => y.id !== x.id).concat(x).sort((a, b) => a.name.localeCompare(b.name));
        showPeople();
        attachNamed();
        showInputs();
        if (!r.wrote && !r.error) return el.close();
        if (el.isConnected) $('#pLook', el).value = x.look;
        tell(r.wrote ? 'Saved. Read the description, correct anything that is wrong, then press Save again.' : `Saved, but the description could not be written (${r.error}). You can type one yourself.`);
      } catch (e) { tell(e.message); } finally { btn.disabled = false; }
    };
  }

  // ---- the prompt writer ----

  function keepIdea(words, prompt) {
    idea = words;
    wrote = prompt;
    if (idea) localStorage.setItem(WROTE, JSON.stringify({ idea, prompt }));
    else localStorage.removeItem(WROTE);
    showIdea();
  }

  function showIdea() {
    const cost = info ? ` · about ${rm(info.helpCost.write)}` : '';
    $('#aWrite').textContent = `${idea ? 'Write it again' : 'Write the prompt for me'}${cost}`;
    $('#aWriteHelp').innerHTML = idea ? `Written from your words: "${esc(idea.length > 140 ? `${idea.slice(0, 140)}…` : idea)}". Change anything you like. <button class="alink" id="aBack">Put my words back</button>`
      : 'Type a rough idea above, then press this. You can read and change the prompt before paying to paint it.';
    const back = $('#aBack');
    if (back) back.onclick = () => { setWords(idea); keepIdea('', ''); attachNamed(); };
  }

  function setWords(text) {
    $('#aText').value = text;
    localStorage.setItem(DRAFT, text);
  }

  async function write() {
    const btn = $('#aWrite');
    const box = $('#aText');
    const text = box.value.trim();
    if (btn.disabled) return;
    if (!text) { say('Type your idea first, in your own words.'); box.focus(); return; }
    // Pressed again without changing anything: start over from the first idea.
    const from = idea && text === wrote ? idea : text;
    attachNamed();
    btn.disabled = box.readOnly = $('#aGo').disabled = true;
    btn.textContent = 'Writing…';
    say('');
    try {
      const { prompt } = await call('admin/art/write', { body: { idea: from, inputs: inputs.map((p) => p.id), changing, look: $('#aLook').checked, shape: $('#aShape').value } });
      setWords(prompt);
      keepIdea(from, prompt);
      box.scrollTop = 0;
    } catch (e) { say(e.message); } finally {
      btn.disabled = box.readOnly = false;
      $('#aGo').disabled = !info?.ready;
      showIdea();
    }
  }

  function showInputs() {
    $('#aInputs').innerHTML = inputs.map((p, i) => `<div class="ain"><img src="${esc(p.has_thumb ? pic(p, 'thumb') : pic(p, 'picture'))}" alt="Picture ${i + 1}" /><span>${i + 1}</span>${personIn(p) && !(changing && i === 0) ? `<em>${esc(personIn(p).name)}</em>` : ''}
      <button data-out="${p.id}" aria-label="Remove picture ${i + 1}" title="Remove">×</button></div>`).join('');
    $$('[data-out]', $('#aInputs')).forEach((b) => (b.onclick = () => {
      const id = Number(b.dataset.out);
      if (inputs[0]?.id === id) changing = false;
      inputs = inputs.filter((p) => p.id !== id);
      own.delete(id);
      refused.add(id);
      showInputs();
    }));
    const n = inputs.length;
    if (!n) changing = false;
    const scene = isScene();
    $('#aHelp').textContent = !n ? 'Painting something new. To change a picture, add it first.'
      : scene ? 'Painting a new scene with the characters above. Say what is happening and where.'
      : n === 1 ? 'Say what to change in this picture, or describe a new scene with the same character.'
        : 'Picture 1 is the one being changed. The others are references. Call them "picture 1", "picture 2" and so on in your words.';
    $('#aText').placeholder = !scene ? 'For example: make it night, with snow falling and blood on her blade…' : 'For example: a lone elven captain on a burning wall at dusk, sword drawn…';
    $('#aLookRow').hidden = !scene;
    $('#aAdd').hidden = n >= most();
    // Changing a picture keeps its own shape, unless another was picked.
    const was = $('#aShape').value;
    $('#aShape').innerHTML = (scene ? '' : '<option value="auto">Same shape as picture 1</option>') + SHAPES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
    if (shapeChosen && (was !== 'auto' || !scene)) $('#aShape').value = was;
    else { shapeChosen = false; $('#aShape').value = scene ? '16:9' : 'auto'; }
    showPrice();
    showPeople();
  }

  function use(p, alone) {
    if (alone) { inputs = [p]; changing = true; own.clear(); }
    else if (!inputs.some((x) => x.id === p.id)) {
      if (inputs.length >= most()) { say(`Use ${most()} pictures at most.`); return; }
      inputs.push(p);
    }
    own.delete(p.id);
    refused.delete(p.id);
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
    attachNamed();
    btn.disabled = true;
    say('');
    try {
      const { picture } = await call('admin/art', { body: { prompt, shape: $('#aShape').value, size: $('#aSize').value, look: $('#aLook').checked, inputs: inputs.map((p) => p.id), changing, idea, check: $('#aCheck').checked } });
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

  async function addFile(file) {
    const bmp = await createImageBitmap(file).catch(() => { throw new Error('That file is not a picture this browser can read.'); });
    const big = await draw(bmp, 2048, 0.92);
    const form = new FormData();
    form.append('file', big.blob, file.name || 'picture.jpg');
    form.append('width', big.width);
    form.append('height', big.height);
    const { picture } = await call('admin/art/upload', { form });
    await smallCopy(picture, bmp, big.width, big.height);
    pictures.unshift(picture);
    showWall();
    return picture;
  }

  async function upload(file) {
    if (inputs.length >= most()) return;
    say('Adding the picture…');
    try {
      inputs.push(await addFile(file));
      showInputs();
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
      people = data.people;
      more = data.more;
      pictures = older ? pictures.concat(data.pictures) : data.pictures;
      $('#aSetup').hidden = data.ready;
      $('#aGo').disabled = !data.ready;
      $('#aLookText').textContent = data.look;
      $('#aSum').textContent = data.n ? `${data.n} ${data.n === 1 ? 'picture' : 'pictures'}, ${(data.bytes / 1048576).toFixed(0)} MB. About ${rm(data.spent)} spent on painting.` : '';
      $('#aCheckHelp').textContent = `About ${rm(data.helpCost.check)} a picture, from your OpenRouter credit. Nothing is corrected until you say so.`;
      showInputs();
      attachNamed();
      showIdea();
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

  const looking = (p) => p.check?.status === 'wanted' || p.check?.status === 'checking';
  const badge = (p) => (looking(p) ? '<em>Looking for mistakes…</em>'
    : p.check?.status !== 'done' ? ''
      : p.check.problems.length ? `<em class="todo">${p.check.problems.length} to look at</em>` : '<em>No mistakes found</em>');

  function tile(p) {
    const label = p.kind === 'upload' ? 'Uploaded' : p.prompt;
    if (p.status === 'painting') return `<div class="atile wait" data-id="${p.id}"><div><b>${p.changing ? 'Changing it…' : 'Painting…'}</b><small>Up to a minute or so. You can leave this page.</small></div></div>`;
    if (p.status === 'failed') return `<div class="atile bad" data-id="${p.id}"><div><b>Not painted</b><small>${esc(p.error)}</small><span><button data-again="${p.id}">Use these words again</button> <button data-bin="${p.id}">Remove</button></span></div></div>`;
    return `<button class="atile" data-open="${p.id}" title="${esc(label.slice(0, 160))}"><img loading="lazy" src="${esc(pic(p, p.has_thumb ? 'thumb' : 'picture'))}" alt="${esc(label.slice(0, 160))}" />${p.kind === 'upload' ? '<i>Uploaded</i>' : ''}${badge(p)}</button>`;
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
    changing = p.changing && inputs[0]?.id === p.inputs[0];
    own.clear();
    refused = new Set(people.map((x) => x.picture?.id).filter((id) => id && !p.inputs.includes(id)));
    keepIdea(p.changing ? '' : p.idea, p.prompt);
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
    const about = p.kind === 'upload' ? 'Uploaded picture' : `${p.changing ? 'Changed from another picture' : p.people.length ? `Painted with ${esc(p.people.map((x) => x.name).join(' and '))}` : 'Painted from words'}, about ${rm(p.cost)}`;
    const el = sheet('Picture', `
      <div class="amark"><img src="${esc(pic(p, 'picture'))}" alt="${esc(p.kind === 'upload' ? 'Uploaded picture' : p.prompt.slice(0, 200))}" /></div>
      <p class="muted">${about}${p.width ? ` · ${p.width} by ${p.height}` : ''} · ${new Date(p.created).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>
      <div class="acheck" data-check></div>
      ${p.kind === 'paint' ? `<p class="awords">${p.idea && p.idea !== p.prompt ? `${p.changing ? 'First asked for' : 'Your words'}: ${esc(p.idea)}\n\n` : ''}${esc(p.prompt)}</p>` : ''}
      <p class="err" data-err></p>
      <div class="actions">
        <button class="btn small ghost" data-do="bin">Delete</button>
        ${p.kind === 'paint' ? '<button class="btn small" data-do="again">Use these words again</button>' : ''}
        ${personIn(p) ? '' : '<button class="btn small" data-do="person">Save as a character</button>'}
        <button class="btn small" data-do="add">Add as a reference</button>
        <button class="btn small" data-do="detail" ${info.ready ? '' : 'disabled'} title="Paints the same picture again in the largest size, with finer skin, hair, cloth and metal">Add fine detail · about ${rm(info.prices.sizes['4K'] + info.prices.perPicture)}</button>
        <a class="btn small" style="text-decoration:none;color:inherit" href="${esc(pic(p, 'picture'))}?save=1" download>Download</a>
        <button class="btn small blood" data-do="change">Change this picture</button>
        <button class="btn small" data-do="close">Close</button>
      </div>`);
    const tell = (t) => { $('[data-err]', el).textContent = t; };
    const circle = circler($('.amark', el));
    viewing = { id: p.id, show: () => el.isConnected && showCheck(p, $('[data-check]', el), circle) };
    viewing.show();
    el.act = async (what, btn) => {
      if (what === 'bin') {
        if (!confirm('Delete this picture for good? This cannot be undone.')) return;
        if (await bin(p)) el.close(); else { tell($('#aErr').textContent); say(''); }
        return;
      }
      if (what === 'look') {
        btn.disabled = true;
        try {
          Object.assign(p, (await call(`admin/art/${p.id}/check`, { method: 'POST' })).picture);
          viewing?.show();
          showWall();
          poll();
        } catch (e) { btn.disabled = false; tell(e.message); }
        return;
      }
      if (what === 'circle') {
        if (circle.on) circle.clear();
        else {
          circle.start();
          // The circle is about the words, so nothing else is fixed unless it is ticked again.
          $$('[data-pick]', el).forEach((c) => { c.checked = false; });
          $('.amark', el).scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        $('[data-check]', el).oninput();
        return;
      }
      if (what === 'fix' || what === 'detail') {
        btn.disabled = true;
        tell('');
        try {
          const body = { fixOf: p.id, check: $('#aCheck').checked };
          if (what === 'detail') body.detail = true;
          else {
            body.picks = $$('[data-pick]', el).filter((c) => c.checked).map((c) => Number(c.dataset.pick));
            body.extra = $('[data-extra]', el).value.trim();
            if (circle.drawn) { await sendCircle(p, circle); body.circled = true; }
          }
          const { picture } = await call('admin/art', { body });
          pictures.unshift(picture);
          showWall();
          poll();
          el.close();
          $('#aWall').scrollIntoView({ behavior: 'smooth', block: 'start' });
        } catch (e) { btn.disabled = false; tell(e.message); }
        return;
      }
      el.close();
      if (what === 'change') use(p, true);
      if (what === 'add') use(p, false);
      if (what === 'again') again(p);
      if (what === 'person') openPerson(null, p);
    };
  }

  // Drawing around a spot on the open picture, with a finger or the mouse.
  // Points are kept as parts of the width and height, so they fit any size.
  function circler(frame) {
    let lines = [];
    let cv = null;
    const trace = (ctx, w, h) => {
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = Math.max(2, Math.max(w, h) * 0.006);
      ctx.lineJoin = ctx.lineCap = 'round';
      for (const line of lines) {
        ctx.beginPath();
        line.forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](x * w, y * h));
        ctx.closePath();
        ctx.stroke();
      }
    };
    const redraw = () => {
      const r = cv.getBoundingClientRect();
      const k = window.devicePixelRatio || 1;
      cv.width = Math.round(r.width * k);
      cv.height = Math.round(r.height * k);
      trace(cv.getContext('2d'), cv.width, cv.height);
    };
    return {
      get on() { return !!cv; },
      get drawn() { return lines.some((l) => l.length > 2); },
      trace,
      changed: null,
      start() {
        cv = document.createElement('canvas');
        cv.setAttribute('aria-label', 'Draw around the spot to fix');
        frame.appendChild(cv);
        redraw();
        let line = null;
        const at = (ev) => { const r = cv.getBoundingClientRect(); return [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height].map((v) => Math.min(1, Math.max(0, v))); };
        cv.onpointerdown = (ev) => { ev.preventDefault(); cv.setPointerCapture(ev.pointerId); line = [at(ev)]; lines.push(line); };
        cv.onpointermove = (ev) => { if (line) { line.push(at(ev)); redraw(); } };
        cv.onpointerup = cv.onpointercancel = () => { line = null; lines = lines.filter((l) => l.length > 2); redraw(); this.changed?.(); };
      },
      clear() { cv?.remove(); cv = null; lines = []; },
    };
  }

  // The full picture with the circle drawn on it, sent beside the original.
  async function sendCircle(p, circle) {
    const bmp = await createImageBitmap(await (await fetch(pic(p, 'picture'))).blob());
    const cv = document.createElement('canvas');
    cv.width = bmp.width;
    cv.height = bmp.height;
    const ctx = cv.getContext('2d');
    ctx.drawImage(bmp, 0, 0);
    circle.trace(ctx, cv.width, cv.height);
    const { blob } = await draw(cv, 4096, 0.9);
    const form = new FormData();
    form.append('file', blob, 'circled.jpg');
    await call(`admin/art/${p.id}/mark`, { form });
  }

  // What the checker found in the open picture, and the button that corrects it.
  function showCheck(p, box, circle) {
    const c = p.check;
    if (looking(p)) { box.innerHTML = '<p class="muted">Looking for mistakes… This takes a few seconds.</p>'; return; }
    const again = `<button class="btn small" data-do="look">${c.status ? 'Look again' : 'Look for mistakes'} · about ${rm(info.helpCost.check)}</button>`;
    const list = c.problems.map((x, i) => `<label><input type="checkbox" data-pick="${i}" checked /> <span>${esc(x.what)}</span></label>`).join('');
    const said = p.kind === 'upload' ? '<p><b>Fix one spot</b></p>' : c.status === 'failed' ? `<p>${esc(c.error || 'The checker could not look at this one.')}</p>`
      : c.status !== 'done' ? '<p class="muted">This picture has not been looked over for mistakes.</p>'
        : c.problems.length ? `<p><b>What the checker noticed</b></p>${list}`
          : `<p><b>The checker found no mistakes.</b>${c.good ? ` ${esc(c.good)}` : ''}</p>`;
    const asks = c.problems.length ? 'Anything else to fix? Say it here.' : 'See something wrong? Say what to fix.';
    box.innerHTML = `${said}
      <input type="text" data-extra maxlength="1000" aria-label="Something else to fix" placeholder="${asks}" />
      <p class="muted" data-tip hidden></p>
      <div class="actions">${p.kind === 'paint' ? again : ''}<button class="btn small" data-do="circle">Circle the spot</button><button class="btn small blood" data-do="fix">Fix this</button></div>`;
    const go = $('[data-do="fix"]', box);
    const price = () => {
      const picks = $$('[data-pick]', box).filter((x) => x.checked).map((x) => c.problems[Number(x.dataset.pick)]);
      const refs = new Set(picks.map((x) => people.find((y) => y.id === x.likeness)?.picture?.id).filter((id) => id && id !== p.id)).size;
      const usd = info.prices.sizes[p.size || '2K'] + info.prices.perPicture * Math.min(most(), 1 + refs);
      go.disabled = !info.ready || (!picks.length && !$('[data-extra]', box).value.trim());
      go.textContent = `Fix this · about ${rm(usd)}`;
      $('[data-do="circle"]', box).textContent = circle.on ? 'Remove the circle' : 'Circle the spot';
      $('[data-extra]', box).placeholder = circle.on ? 'What should be there instead?' : asks;
      const tip = $('[data-tip]', box);
      tip.textContent = circle.on ? (circle.drawn ? 'Good. Now say what should be there, then press Fix this.' : 'Draw around the spot on the picture, with your finger or the mouse.')
        : picks.length + ($('[data-extra]', box).value.trim() ? 1 : 0) > 2 ? 'Seedream is most exact with one or two corrections at a time. Fix the worst first, then the rest on the new picture.' : '';
      tip.hidden = !tip.textContent;
    };
    box.oninput = circle.changed = price;
    price();
  }

  // A window over the page. Buttons with data-do end up in el.act.
  function sheet(label, html) {
    const back = document.activeElement;
    const el = document.createElement('div');
    el.className = 'sheet aview';
    el.innerHTML = `<div class="panel" role="dialog" aria-modal="true" aria-label="${label}">${html}</div>`;
    document.body.appendChild(el);
    document.body.style.overflow = 'hidden';
    const key = (ev) => { if (ev.key === 'Escape') el.close(); };
    el.close = () => { el.remove(); document.body.style.overflow = ''; document.removeEventListener('keydown', key); if (back?.isConnected) back.focus({ preventScroll: true }); };
    document.addEventListener('keydown', key);
    $('[data-do="close"]', el).focus({ preventScroll: true });
    el.onclick = (ev) => {
      if (ev.target === el) return el.close();
      const btn = ev.target.closest('[data-do]');
      if (!btn) return undefined;
      return btn.dataset.do === 'close' ? el.close() : el.act?.(btn.dataset.do, btn);
    };
    return el;
  }

  // While something is being painted, ask every few seconds whether it is done.
  async function poll() {
    if (polling) return;
    polling = true;
    let fails = 0;
    while (!document.hidden && fails < 20) {
      const waiting = pictures.filter((p) => p.status === 'painting' || looking(p));
      if (!waiting.length) break;
      await new Promise((r) => setTimeout(r, 3000));
      let changed = false;
      for (const p of waiting) {
        try {
          const { picture } = await call(`admin/art/${p.id}`);
          fails = 0;
          if (picture.status === p.status && picture.check.status === p.check.status) continue;
          const painted = p.status === 'painting' && picture.status !== 'painting';
          Object.assign(p, picture, { has_thumb: p.has_thumb || picture.has_thumb });
          changed = true;
          if (painted) { finishOff(p); credit(); }
          if (viewing?.id === p.id) viewing.show();
        } catch { fails++; }
      }
      if (changed) showWall();
    }
    polling = false;
  }

  start();
  return { open() { opened = true; load(false); } };
}
