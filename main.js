'use strict';
// Mini-Marek – awatar, który chodzi po pulpicie, tańczy do techno i rozmawia po kliknięciu.
const {
  app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, session, desktopCapturer, shell, dialog,
  globalShortcut, clipboard,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = __dirname;
// Po instalacji ustawienia, persona i muzyka leżą w %APPDATA%\Mini-Marek, żeby dało się je edytować.
// Uruchomiona z repo (npm start) aplikacja używa plików z katalogu projektu.
const DATA = app.isPackaged ? app.getPath('userData') : ROOT;

function ensureUserFiles() {
  fs.mkdirSync(path.join(DATA, 'muzyka'), { recursive: true });
  for (const f of ['config.json', 'persona.md', path.join('muzyka', 'demo-150bpm.ogg')]) {
    const dst = path.join(DATA, f);
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, fs.readFileSync(path.join(ROOT, f)));
  }
  const modelDir = path.join(DATA, 'model');
  fs.mkdirSync(modelDir, { recursive: true });
  // domyślny model: Mini-Marek 3D. Podmieniany przy aktualizacji (robot z 0.2.0, starszy marek.glb),
  // ale nie wtedy, gdy Marek wybrał własny model przez menu (wtedy znacznika .domyslny nie ma).
  const have = listModelFiles(modelDir);
  const marker = path.join(modelDir, '.domyslny');
  const stamp = fs.existsSync(marker) ? fs.readFileSync(marker, 'utf8').trim() : null;
  const isOldDefault = have.length === 1 && (have[0] === 'robot.glb'
    || (have[0] === 'marek.glb' && stamp !== app.getVersion() && (stamp !== null || !fs.existsSync(path.join(DATA, 'model-poprzedni')))));
  if (!have.length || isOldDefault) {
    for (const f of have) fs.rmSync(path.join(modelDir, f));
    fs.copyFileSync(path.join(ROOT, 'model', 'marek.glb'), path.join(modelDir, 'marek.glb'));
    fs.writeFileSync(marker, app.getVersion());
  }
}

const MODEL_EXT = /\.(glb|gltf|fbx)$/i;
function listModelFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((f) => MODEL_EXT.test(f)).sort();
  } catch {
    return [];
  }
}
if (app.isPackaged) ensureUserFiles();

function readJSON(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`Nie mogę wczytać ${file}: ${err.message}`);
    return fallback;
  }
}

const configPath = process.env.AWATAR_CONFIG || path.join(DATA, 'config.json');
const config = readJSON(configPath, {});
// starsze ustawienia z %APPDATA% nie znają nowych dostawców czatu (np. Hermesa) – dopisz brakujące
{
  const defaults = readJSON(path.join(ROOT, 'config.json'), {});
  const dc = defaults.czat || {};
  config.czat = config.czat || { ...dc };
  config.czat.dostawcy = { ...(dc.dostawcy || {}), ...(config.czat.dostawcy || {}) };
}
function saveConfig() {
  try { fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`); } catch (err) {
    console.error(`Nie mogę zapisać ${configPath}: ${err.message}`);
  }
}
const personaPath = path.join(DATA, 'persona.md');
const persona = fs.existsSync(personaPath) ? fs.readFileSync(personaPath, 'utf8') : '';

// Linux: przezroczystość okna; WebGL awaryjnie na CPU, gdy brak sterownika GPU.
if (process.platform === 'linux') {
  app.commandLine.appendSwitch('enable-transparent-visuals');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

if (!app.requestSingleInstanceLock()) app.quit();
if (process.platform === 'win32') app.setAppUserModelId('local.minimarek.awatar');

let win = null;
let tray = null;
const menuState = {
  dance: false,
  music: false,
  listen: config.nasluchSystemu !== false,
};

function findMusic() {
  const m = config.muzyka || {};
  if (m.plik) {
    const p = path.isAbsolute(m.plik) ? m.plik : path.join(DATA, m.plik);
    if (fs.existsSync(p)) return p;
  }
  const dir = path.join(DATA, 'muzyka');
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir)
    .filter((f) => /\.(mp3|ogg|opus|wav|m4a|flac|webm)$/i.test(f))
    .sort((a, b) => (a.startsWith('demo') ? 1 : 0) - (b.startsWith('demo') ? 1 : 0) || a.localeCompare(b));
  return files.length ? path.join(dir, files[0]) : null;
}

// ---- Playlista z linku (SoundCloud, YouTube, Mixcloud…): osobne okno odtwarzacza
let player = null;
let playlistPlaying = false;

function playlistUrl() { return (config.playlista || {}).url || ''; }

// Link → strona odtwarzacza. Krótkie linki (on.soundcloud.com, youtu.be) rozwija sieć.
async function playerPage(url) {
  let u = url.trim();
  if (/^https?:\/\/(on\.soundcloud\.com|soundcloud\.app\.goo\.gl)\//i.test(u)) {
    try {
      const r = await fetch(u, { redirect: 'follow' });
      u = r.url.split('?')[0];
    } catch { /* zostaw krótki link – widżet też go zwykle rozumie */ }
  }
  if (/soundcloud\.com\//i.test(u)) {
    return `https://w.soundcloud.com/player/?url=${encodeURIComponent(u)}&auto_play=true&visual=true&show_comments=false`;
  }
  const yt = u.match(/[?&]list=([\w-]+)/);
  if (/youtu/i.test(u) && yt) return `https://www.youtube.com/embed/videoseries?list=${yt[1]}&autoplay=1`;
  const v = u.match(/(?:youtu\.be\/|[?&]v=)([\w-]{11})/);
  if (v) return `https://www.youtube.com/embed/${v[1]}?autoplay=1`;
  return u; // inne serwisy: strona jak jest
}

function setPlaylistPlaying(on) {
  if (on === playlistPlaying) return;
  playlistPlaying = on;
  // taniec w rytm metronomu (bpm z config.json); na Windowsie nasłuch dźwięku i tak łapie prawdziwy rytm
  if (!menuState.dance) send('cmd', on ? 'dance-on' : 'dance-off');
  refreshMenu();
}

async function startPlaylist(showWindow = false) {
  const url = playlistUrl();
  if (!url) {
    send('say', 'Skopiuj link do playlisty i wybierz „Wklej link do playlisty” w menu – albo wklej go w czacie.');
    return;
  }
  if (!player || player.isDestroyed()) {
    player = new BrowserWindow({
      width: 480, height: 640, show: false, title: 'Mini-Marek – playlista', autoHideMenuBar: true,
      icon: path.join(ROOT, 'assets', 'icon.png'),
      webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    player.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); player.hide(); } });
    player.webContents.on('media-started-playing', () => setPlaylistPlaying(true));
    player.webContents.on('media-paused', () => setPlaylistPlaying(false));
    player.webContents.setWindowOpenHandler(({ url: u }) => { shell.openExternal(u); return { action: 'deny' }; });
  }
  const page = await playerPage(url);
  await player.loadURL(page, { httpReferrer: 'https://mini-marek.app/' }).catch(() => {});
  if (showWindow) player.show();
  send('say', 'Puszczam Twoją playlistę!');
  refreshMenu();
}

function stopPlaylist() {
  if (player && !player.isDestroyed()) player.destroy();
  player = null;
  setPlaylistPlaying(false);
  refreshMenu();
}

function setPlaylist(url) {
  if (!/^https?:\/\/\S+$/i.test((url || '').trim())) {
    send('say', 'To nie wygląda na link. Skopiuj adres playlisty (https://…).');
    return false;
  }
  config.playlista = { ...(config.playlista || {}), url: url.trim() };
  saveConfig();
  startPlaylist();
  return true;
}
ipcMain.handle('set-playlist', (_e, url) => setPlaylist(url));

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function fitToWorkArea() {
  if (!win) return;
  const { workArea } = screen.getPrimaryDisplay();
  win.setBounds(workArea);
}

function createWindow() {
  const { workArea } = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    ...workArea,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    icon: path.join(ROOT, 'assets', 'icon.png'),
    webPreferences: {
      preload: path.join(ROOT, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: false });
  // Okno przepuszcza kliknięcia, dopóki kursor nie jest nad postacią albo dymkiem.
  win.setIgnoreMouseEvents(true, { forward: true });
  win.loadFile(path.join(ROOT, 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  if (process.env.AWATAR_DEVTOOLS) win.webContents.openDevTools({ mode: 'detach' });
}

// Śledzenie kursora: działa też na Linuksie, gdzie { forward: true } nie przekazuje ruchu myszy.
let hoverState = null;
setInterval(() => {
  if (!win || win.isDestroyed() || !win.isVisible()) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  send('cursor', { x: p.x - b.x, y: p.y - b.y });
}, 40);

ipcMain.on('hover', (_e, over) => {
  if (!win || over === hoverState) return;
  hoverState = over;
  win.setIgnoreMouseEvents(!over, { forward: true });
});

ipcMain.on('focus', () => {
  if (win) win.focus();
});

ipcMain.handle('get-config', () => {
  const music = findMusic();
  return {
    config,
    modelFiles: listModelFiles(path.join(DATA, 'model'))
      .map((f) => ({ name: f, url: pathToFileURL(path.join(DATA, 'model', f)).href })),
    platform: process.platform,
    musicUrl: music ? pathToFileURL(music).href : null,
    musicName: music ? path.basename(music) : null,
    listen: menuState.listen,
  };
});

// ---- Czat: dowolny serwer zgodny z OpenAI /chat/completions (Ollama, Gemini, OpenRouter…)
ipcMain.handle('chat', async (event, { id, messages }) => {
  const c = config.czat || {};
  const providers = c.dostawcy || {};
  const prov = providers[c.dostawca] || Object.values(providers)[0];
  if (!prov) return { ok: false, error: 'Brak dostawcy czatu w config.json' };

  const key = prov.apiKey || (prov.apiKeyEnv ? process.env[prov.apiKeyEnv] : '');
  if (prov.apiKeyEnv && !key) {
    return { ok: false, error: `Brak klucza API: wpisz „apiKey” u dostawcy „${c.dostawca}” w config.json albo ustaw zmienną środowiskową ${prov.apiKeyEnv}` };
  }
  const history = (messages || []).slice(-(c.historia || 12));
  const body = {
    model: prov.model,
    messages: [{ role: 'system', content: persona }, ...history],
    stream: true,
    max_tokens: c.maxTokens || 800,
    temperature: c.temperatura ?? 0.8,
    ...(prov.extra || {}),
  };
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers.Authorization = `Bearer ${key}`;

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (prov.limitCzasuSek || c.limitCzasuSek || 180) * 1000);
  try {
    const res = await fetch(`${prov.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
      method: 'POST', headers, body: JSON.stringify(body), signal: ctrl.signal,
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`);
    }
    let full = '';
    const ctype = res.headers.get('content-type') || '';
    if (!ctype.includes('event-stream')) {
      const j = await res.json();
      full = j.choices?.[0]?.message?.content || '';
      if (full) event.sender.send('chat-chunk', { id, text: full });
      return { ok: true, text: full };
    }
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') continue;
        try {
          const delta = JSON.parse(data).choices?.[0]?.delta?.content;
          if (delta) {
            full += delta;
            event.sender.send('chat-chunk', { id, text: delta });
          }
        } catch { /* niepełna linia – pomijamy */ }
      }
    }
    return { ok: true, text: full };
  } catch (err) {
    const msg = err.name === 'AbortError' ? 'model nie odpowiedział w wyznaczonym czasie' : err.message;
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
});

// ---- Menu pod prawym przyciskiem na figurce
ipcMain.on('show-menu', () => {
  if (win && !win.isDestroyed()) buildMenu().popup({ window: win });
});

// ---- Menu w zasobniku systemowym
function buildMenu() {
  const bpm = config.bpm || 150;
  return Menu.buildFromTemplate([
    { label: 'Pogadaj ze mną', click: () => send('cmd', 'chat') },
    { label: 'Fikołek!', click: () => send('cmd', 'flip') },
    {
      label: 'Z kim rozmawia czat',
      submenu: Object.entries((config.czat || {}).dostawcy || {}).map(([k, p]) => ({
        label: p.nazwa || k, type: 'radio', checked: config.czat.dostawca === k,
        click: () => { config.czat.dostawca = k; saveConfig(); refreshMenu(); },
      })),
    },
    { type: 'separator' },
    {
      label: `Tańcz (metronom ${bpm} BPM)`, type: 'checkbox', checked: menuState.dance,
      click: (item) => { menuState.dance = item.checked; send('cmd', item.checked ? 'dance-on' : 'dance-off'); },
    },
    {
      label: 'Puść muzykę z folderu „muzyka”', type: 'checkbox', checked: menuState.music,
      click: (item) => { menuState.music = item.checked; send('cmd', item.checked ? 'music-on' : 'music-off'); },
    },
    {
      label: player ? 'Zatrzymaj playlistę' : 'Graj moją playlistę',
      enabled: !!playlistUrl() || !!player,
      click: () => (player ? stopPlaylist() : startPlaylist()),
    },
    { label: 'Wklej link do playlisty (ze schowka)', click: () => setPlaylist(clipboard.readText()) },
    { label: 'Pokaż odtwarzacz (następny utwór, głośność)', enabled: !!player, click: () => player && player.show() },
    {
      label: 'Tańcz, gdy w komputerze gra muzyka', type: 'checkbox', checked: menuState.listen,
      click: (item) => { menuState.listen = item.checked; send('cmd', item.checked ? 'listen-on' : 'listen-off'); },
    },
    { type: 'separator' },
    {
      label: 'Schowaj / pokaż',
      click: () => { if (win.isVisible()) win.hide(); else win.showInactive(); },
    },
    { type: 'separator' },
    { label: 'Wybierz model 3D…', click: chooseModel },
    { label: 'Otwórz folder ustawień, muzyki i modelu', click: () => shell.openPath(DATA) },
    { label: 'Uruchom ponownie (wczytaj ustawienia)', click: () => { app.relaunch(); app.exit(0); } },
    ...(app.isPackaged && process.platform !== 'linux' ? [{
      label: process.platform === 'darwin' ? 'Uruchamiaj razem z macOS' : 'Uruchamiaj razem z Windows', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    }] : []),
    { label: `Zamknij Mini-Marka (${process.platform === 'darwin' ? '⌘⌥Q' : 'Ctrl+Alt+Q'})`, click: () => app.quit() },
  ]);
}

// Nowy model: wszystkie zaznaczone pliki (postać + osobne animacje) trafiają do folderu „model”,
// poprzednie do „model-poprzedni”.
async function chooseModel() {
  const r = await dialog.showOpenDialog({
    title: 'Wybierz model 3D (postać i animacje)',
    filters: [{ name: 'Model 3D', extensions: ['glb', 'gltf', 'fbx', 'bin', 'png', 'jpg', 'jpeg'] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (r.canceled || !r.filePaths.length) return;
  const dir = path.join(DATA, 'model');
  const old = path.join(DATA, 'model-poprzedni');
  fs.rmSync(old, { recursive: true, force: true });
  if (fs.existsSync(dir)) fs.renameSync(dir, old);
  fs.mkdirSync(dir, { recursive: true });
  for (const f of r.filePaths) fs.copyFileSync(f, path.join(dir, path.basename(f)));
  if (win) win.reload();
}

function refreshMenu() { if (tray) tray.setContextMenu(buildMenu()); }
ipcMain.on('menu-state', (_e, s) => {
  Object.assign(menuState, s);
  refreshMenu();
});

app.whenReady().then(() => {
  // Dźwięk systemowy (loopback) do wykrywania rytmu. Działa na Windowsie; gdzie indziej
  // aplikacja przechodzi na metronom albo muzykę z folderu.
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    desktopCapturer.getSources({ types: ['screen'] })
      .then((sources) => {
        if (!sources.length) return callback({});
        if (process.platform === 'win32' || process.platform === 'darwin') {
          callback({ video: sources[0], audio: 'loopback' });
        } else {
          callback({ video: sources[0] });
        }
      })
      .catch(() => callback({}));
  });

  const icon = nativeImage.createFromPath(path.join(ROOT, 'assets', 'tray.png'));
  tray = new Tray(icon.isEmpty() ? nativeImage.createEmpty() : icon.resize({ width: 20, height: 20 }));
  tray.setToolTip('Mini-Marek');
  tray.setContextMenu(buildMenu());
  tray.on('click', () => send('cmd', 'chat'));
  // awaryjne zamknięcie z klawiatury, gdy ikona w zasobniku jest schowana
  globalShortcut.register('CommandOrControl+Alt+Q', () => app.quit());

  const start = () => createWindow();
  if (process.platform === 'linux') setTimeout(start, 300); else start();

  screen.on('display-metrics-changed', fitToWorkArea);
  screen.on('display-added', fitToWorkArea);
  screen.on('display-removed', fitToWorkArea);
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
