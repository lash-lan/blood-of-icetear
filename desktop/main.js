// Blood of Icetear, installed. The game itself is the same one that runs in the browser: this only gives it a window,
// the strong graphics card, and its files from disk instead of from the internet.
const { app, BrowserWindow, protocol, ipcMain, session, screen } = require('electron');
const fs = require('fs'), path = require('path');
const ROOT = app.isPackaged ? path.join(process.resourcesPath, 'game') : path.join(__dirname, 'game');
const TYPE = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', woff2: 'font/woff2', mp3: 'audio/mpeg', ogg: 'audio/ogg', webm: 'audio/webm', glb: 'model/gltf-binary', bin: 'application/octet-stream', hdr: 'application/octet-stream' };
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('disable-component-update');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
if (process.env.BOI_SOFT) { app.commandLine.appendSwitch('use-gl', 'angle'); app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }
protocol.registerSchemesAsPrivileged([{ scheme: 'icetear', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);
if (!app.requestSingleInstanceLock()) app.quit();

let win;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.whenReady().then(() => {
  protocol.handle('icetear', async q => {
    const rel = decodeURIComponent(new URL(q.url).pathname).replace(/^\/+/, '') || 'index.html', f = path.normalize(path.join(ROOT, rel));
    if (!f.startsWith(ROOT + path.sep)) return new Response('no', { status: 403 });
    try { const b = await fs.promises.readFile(f); return new Response(b, { headers: { 'content-type': TYPE[f.split('.').pop()] || 'application/octet-stream', 'content-length': String(b.length) } }); }
    catch { return new Response('not found', { status: 404 }); }
  });
  // the game needs the mouse and the full screen, and nothing else about you
  const ok = p => p === 'pointerLock' || p === 'fullscreen';
  session.defaultSession.setPermissionRequestHandler((w, p, done) => done(ok(p)));
  session.defaultSession.setPermissionCheckHandler((w, p) => ok(p));
  session.defaultSession.webRequest.onBeforeRequest((d, done) => done({ cancel: !/^(icetear|blob|data|devtools|chrome-extension):/.test(d.url) }));
  session.defaultSession.setSpellCheckerEnabled(false);
  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({ width: Math.min(1600, width), height: Math.min(900, height), fullscreen: !process.env.BOI_WINDOW, autoHideMenuBar: true, backgroundColor: '#120f14', show: false, title: 'Blood of Icetear',
    icon: path.join(ROOT, 'icon.png'), webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: true, spellcheck: false } });
  win.setMenu(null);
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, u) => { if (!u.startsWith('icetear://game/')) e.preventDefault(); });
  win.webContents.on('before-input-event', (e, k) => {
    if (k.type !== 'keyDown') return;
    if (k.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (k.control && !k.alt && ['w', 'r', '=', '-', '0'].includes(k.key.toLowerCase())) e.preventDefault(); // a stray Ctrl+W must never close the game
  });
  win.loadURL('icetear://game/index.html');
});
ipcMain.on('quit', () => app.quit());
app.on('window-all-closed', () => app.quit());
