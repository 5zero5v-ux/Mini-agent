'use strict';
// Mini-Agent – awatar, który chodzi po pulpicie, tańczy do techno i rozmawia po kliknięciu.
const {
  app, BrowserWindow, screen, ipcMain, Tray, Menu, nativeImage, session, desktopCapturer, shell, dialog,
  globalShortcut, clipboard, safeStorage,
} = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const ROOT = __dirname;
// Po instalacji ustawienia, persona i muzyka leżą w %APPDATA%\Mini-Agent, żeby dało się je edytować.
// Uruchomiona z repo (npm start) aplikacja używa plików z katalogu projektu.
const DATA = app.isPackaged ? app.getPath('userData') : ROOT;
// Do 0.6.0 aplikacja nazywała się Mini-Marek: przenieś stare ustawienia, klucze, muzykę i model.
if (app.isPackaged && !fs.existsSync(path.join(DATA, 'config.json'))) {
  const old = path.join(app.getPath('appData'), 'Mini-Marek');
  if (fs.existsSync(path.join(old, 'config.json'))) {
    try {
      fs.mkdirSync(DATA, { recursive: true });
      for (const f of ['config.json', 'persona.md', 'muzyka', 'model', 'model-poprzedni']) {
        const src = path.join(old, f);
        if (fs.existsSync(src)) fs.cpSync(src, path.join(DATA, f), { recursive: true });
      }
      // Pamięć przeglądarki z logowaniami do aplikacji (WhatsApp, Messenger…) i Pęk kluczy safeStorage:
      for (const f of ['Partitions', 'Local State']) {
        const src = path.join(old, f);
        if (fs.existsSync(src)) fs.cpSync(src, path.join(DATA, f), { recursive: true });
      }
    } catch (err) { console.error(`Nie przeniosłem ustawień Mini-Marka: ${err.message}`); }
  }
}

function ensureUserFiles() {
  fs.mkdirSync(path.join(DATA, 'muzyka'), { recursive: true });
  for (const f of ['config.json', 'persona.md', path.join('muzyka', 'demo-150bpm.ogg')]) {
    const dst = path.join(DATA, f);
    if (!fs.existsSync(dst)) fs.writeFileSync(dst, fs.readFileSync(path.join(ROOT, f)));
  }
  const modelDir = path.join(DATA, 'model');
  fs.mkdirSync(modelDir, { recursive: true });
  // domyślny model: Mini-Agent 3D. Podmieniany przy aktualizacji (robot z 0.2.0, starszy marek.glb),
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
  for (const [k, p] of Object.entries(config.czat.dostawcy)) {
    const def = (dc.dostawcy || {})[k] || {};
    for (const f of ['rodzaj', 'pomoc', 'link', 'nazwa']) if (def[f] && !p[f]) p[f] = def[f];
  }
}
// Ostatnio wczytany/zapisany stan pliku. Gdy ktoś zmieni config.json ręcznie przy działającej aplikacji
// (np. dopisze klucz API), zapis z menu nie może tego skasować: łączymy trójstronnie – zmiany z dysku
// wygrywają tam, gdzie aplikacja w tym czasie niczego nie zmieniała.
let configSnapshot = JSON.parse(JSON.stringify(config));
function merge3(base, mine, disk) {
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (same(mine, base)) return disk === undefined ? mine : disk;
  if (same(disk, base) || disk === undefined) return mine;
  const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!obj(base) || !obj(mine) || !obj(disk)) return mine;
  const out = {};
  for (const k of new Set([...Object.keys(mine), ...Object.keys(disk)])) {
    const v = merge3(base[k], mine[k], disk[k]);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
function saveConfig() {
  try {
    if (fs.existsSync(configPath)) {
      const disk = JSON.parse(fs.readFileSync(configPath, 'utf8'));
      // kopia: merge3 może zwrócić sam obiekt config, a niżej czyścimy jego klucze
      const merged = JSON.parse(JSON.stringify(merge3(configSnapshot, config, disk)));
      for (const k of Object.keys(config)) delete config[k];
      Object.assign(config, merged);
    }
  } catch { /* uszkodzony plik na dysku – zapisujemy stan z pamięci */ }
  try {
    fs.writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
    configSnapshot = JSON.parse(JSON.stringify(config));
  } catch (err) {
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

if (!app.requestSingleInstanceLock()) {
  console.log('Mini-Agent już działa – ta kopia się zamyka (pierwsza pokaże dymek).');
  app.quit();
}
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (!win.isVisible() || hiding) { showPet(); return; }
  win.webContents.send('say', 'Już działam! Kliknij mnie, żeby otworzyć menu.');
});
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
// Serwisy z DRM (Widevine) nie zagrają w Electronie bez licencji – otwieramy je w ich aplikacji albo w przeglądarce.
// Mini-Agent i tak tańczy, gdy włączone jest „Tańcz, gdy w komputerze gra muzyka”.
function externalMusic(url) {
  const u = url.trim();
  const sp = u.match(/open\.spotify\.com\/(?:intl-\w+\/)?(playlist|album|track|artist)\/(\w+)/i);
  if (sp && app.getApplicationNameForProtocol('spotify:')) return `spotify:${sp[1]}:${sp[2]}`;
  if (/spotify\.com|music\.apple\.com|tidal\.com|deezer\.com|music\.amazon\./i.test(u)) return u;
  return null;
}

// Skróty do serwisów w menu „Muzyka”
const SERWISY = [
  ['SoundCloud', 'https://soundcloud.com/discover'],
  ['YouTube Music', 'https://music.youtube.com/'],
  ['YouTube', 'https://www.youtube.com/'],
  ['Mixcloud', 'https://www.mixcloud.com/'],
  ['Bandcamp', 'https://bandcamp.com/'],
  ['Spotify', 'https://open.spotify.com/'],
  ['Apple Music', 'https://music.apple.com/'],
  ['Tidal', 'https://listen.tidal.com/'],
  ['Deezer', 'https://www.deezer.com/'],
];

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
  // YouTube Music: pełna strona (można się zalogować); link do playlisty od razu gra
  if (/music\.youtube\.com/i.test(u)) {
    const l = u.match(/[?&]list=([\w-]+)/);
    return l ? `https://music.youtube.com/watch?list=${l[1]}` : u;
  }
  if (/mixcloud\.com\//i.test(u) && !/widget/i.test(u)) {
    const feed = new URL(u).pathname;
    return `https://player-widget.mixcloud.com/widget/iframe/?feed=${encodeURIComponent(feed)}&autoplay=1`;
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

let playerLink = null;
function playerToBrowser() {
  if (player && !player.isDestroyed()) { player.webContents.stop(); player.hide(); }
  setPlaylistPlaying(false);
  if (playerLink) shell.openExternal(playerLink);
  send('say', 'Google nie pozwala zalogować się w moim okienku – otwieram muzykę w Twojej przeglądarce. Włącz „Tańcz, gdy w komputerze gra muzyka”, to zatańczę.');
}

async function startPlaylist(showWindow = false, link = null) {
  const url = link || playlistUrl();
  if (!url) {
    send('say', 'Skopiuj link do playlisty i wybierz „Wklej link do playlisty” w menu – albo wklej go w czacie.');
    return;
  }
  const ext = externalMusic(url);
  if (ext) {
    shell.openExternal(ext);
    send('say', 'Ten serwis gra w swojej aplikacji – włącz „Tańcz, gdy w komputerze gra muzyka”, to zatańczę.');
    return;
  }
  if (!player || player.isDestroyed()) {
    player = new BrowserWindow({
      width: 520, height: 720, show: false, title: 'Mini-Agent – muzyka', autoHideMenuBar: true,
      icon: path.join(ROOT, 'assets', 'icon.png'),
      // osobna, trwała sesja: logowanie do YouTube Music czy SoundCloud zostaje zapamiętane
      webPreferences: { partition: 'persist:muzyka', contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    player.webContents.setUserAgent(CHROME_UA);
    player.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); player.hide(); } });
    player.webContents.on('media-started-playing', () => setPlaylistPlaying(true));
    player.webContents.on('media-paused', () => setPlaylistPlaying(false));
    player.webContents.setWindowOpenHandler(({ url: u }) => {
      if (GOOGLE_LOGIN.test(u)) { playerToBrowser(); return { action: 'deny' }; }
      shell.openExternal(u);
      return { action: 'deny' };
    });
    guardGoogleLogin(player.webContents, () => playerToBrowser());
  }
  playerLink = url;
  const page = await playerPage(url);
  await player.loadURL(page, { httpReferrer: 'https://mini-marek.app/', userAgent: CHROME_UA }).catch(() => {});
  if (showWindow) player.show();
  send('say', link ? 'Wybierz coś i włącz – zatańczę!' : 'Puszczam Twoją playlistę!');
  refreshMenu();
}

function stopPlaylist() {
  if (player && !player.isDestroyed()) player.destroy();
  player = null;
  setPlaylistPlaying(false);
  refreshMenu();
}

// ---- Okno „Muzyka”: wybór źródła w aplikacji (serwisy, zapisane linki, folder z plikami)
let musicPanel = null;
let nowPlaying = ''; // co ostatnio włączono (nazwa serwisu albo playlisty)

function linkName(url) {
  const s = SERWISY.find(([, u]) => u === url);
  if (s) return s[0];
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|on|m|open|music)\./, (m) => (m === 'music.' ? 'music.' : ''));
    const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || '');
    return last ? `${host} – ${last}` : host;
  } catch { return url; }
}

function remember(url) {
  if (SERWISY.some(([, u]) => u === url)) return;
  const pl = config.playlista || {};
  const list = (pl.zapisane || []).filter((x) => x.url !== url);
  list.unshift({ nazwa: linkName(url), url });
  config.playlista = { ...pl, url, zapisane: list.slice(0, 12) };
  saveConfig();
}

function musicState() {
  const pl = config.playlista || {};
  const saved = pl.zapisane && pl.zapisane.length ? pl.zapisane : (pl.url ? [{ nazwa: linkName(pl.url), url: pl.url }] : []);
  return {
    serwisy: SERWISY.map(([nazwa, url]) => ({ nazwa, url, zewn: !!externalMusic(url) })),
    zapisane: saved,
    gra: playlistPlaying,
    otwarte: !!player,
    folder: menuState.music,
    teraz: nowPlaying,
  };
}

function pushMusicState() {
  if (musicPanel && !musicPanel.isDestroyed()) musicPanel.webContents.send('muzyka-stan', musicState());
}

function openMusicPanel() {
  if (musicPanel && !musicPanel.isDestroyed()) { musicPanel.show(); musicPanel.focus(); return; }
  musicPanel = new BrowserWindow({
    width: 420, height: 600, title: 'Mini-Agent – muzyka', autoHideMenuBar: true, resizable: true,
    icon: path.join(ROOT, 'assets', 'icon.png'), backgroundColor: '#15161a',
    webPreferences: { preload: path.join(ROOT, 'preload-muzyka.js'), contextIsolation: true, nodeIntegration: false },
  });
  musicPanel.loadFile(path.join(ROOT, 'renderer', 'muzyka.html'));
  musicPanel.on('closed', () => { musicPanel = null; });
}

ipcMain.handle('muzyka-stan', () => musicState());
ipcMain.on('open-music', () => openMusicPanel());

// ---- Menu w dymku (kliknięcie w postać): dane i akcje
ipcMain.handle('menu-dane', () => ({
  kom: apps().map((a) => ({ key: a.id, nazwa: a.nazwa, n: appUnread[a.id] || 0 })),
  dance: menuState.dance,
  listen: menuState.listen,
  muzykaGra: playlistPlaying || menuState.music,
  teraz: nowPlaying,
  zamknij: process.platform === 'darwin' ? '⌘⌥Q' : 'Ctrl+Alt+Q',
}));
ipcMain.handle('menu-akcja', (_e, a, arg) => {
  switch (a) {
    case 'muzyka': openMusicPanel(); break;
    case 'kom': openApp(arg); break;
    case 'aplikacje': openAppsWindow(); break;
    case 'dance': menuState.dance = !menuState.dance; send('cmd', menuState.dance ? 'dance-on' : 'dance-off'); refreshMenu(); break;
    case 'listen': menuState.listen = !menuState.listen; send('cmd', menuState.listen ? 'listen-on' : 'listen-off'); refreshMenu(); break;
    case 'stop-muzyka':
      stopPlaylist();
      if (menuState.music) { menuState.music = false; send('cmd', 'music-off'); }
      nowPlaying = ''; refreshMenu(); break;
    case 'model': chooseModel(); break;
    case 'klucze': openSettings(); break;
    case 'kreator': openWizard(); break;
    case 'folder': shell.openPath(DATA); break;
    case 'restart': app.relaunch(); app.exit(0); break;
    case 'schowaj': hidePet(); break;
    case 'schowaj-teraz': if (win && !win.isDestroyed()) win.hide(); break;
    case 'zamknij': app.quit(); break;
    case 'menu-systemowe': if (win && !win.isDestroyed()) buildMenu().popup({ window: win }); break;
    default: break;
  }
}); 
ipcMain.handle('muzyka-graj', async (_e, url) => {
  const u = (url || '').trim();
  if (!/^https?:\/\/\S+$/i.test(u)) return { ok: false, error: 'To nie wygląda na link (https://…).' };
  if (menuState.music) { menuState.music = false; send('cmd', 'music-off'); }
  const service = SERWISY.some(([, s]) => s === u);
  if (!service) remember(u);
  nowPlaying = linkName(u);
  await startPlaylist(service, u);
  pushMusicState();
  return { ok: true };
});
ipcMain.handle('muzyka-stop', () => { stopPlaylist(); nowPlaying = ''; pushMusicState(); });
ipcMain.handle('muzyka-folder', (_e, on) => {
  if (on) stopPlaylist();
  menuState.music = !!on;
  nowPlaying = on ? 'folder „muzyka”' : '';
  send('cmd', on ? 'music-on' : 'music-off');
  refreshMenu();
  pushMusicState();
});
ipcMain.handle('muzyka-odtwarzacz', () => { if (player) player.show(); });
ipcMain.handle('muzyka-usun', (_e, url) => {
  const pl = config.playlista || {};
  config.playlista = { ...pl, zapisane: (pl.zapisane || []).filter((x) => x.url !== url) };
  if (pl.url === url) config.playlista.url = (config.playlista.zapisane[0] || {}).url || '';
  saveConfig();
  pushMusicState();
});
ipcMain.handle('muzyka-folder-otworz', () => shell.openPath(path.join(DATA, 'muzyka')));

function setPlaylist(url) {
  if (!/^https?:\/\/\S+$/i.test((url || '').trim())) {
    send('say', 'To nie wygląda na link. Skopiuj adres playlisty (https://…).');
    return false;
  }
  remember(url.trim());
  nowPlaying = linkName(url.trim());
  startPlaylist();
  pushMusicState();
  return true;
}
ipcMain.handle('set-playlist', (_e, url) => setPlaylist(url));

// ---- Połączone aplikacje: strony (WhatsApp, Messenger, Discord, Gmail…) w oknach z licznikiem powiadomień,
// programy z komputera i aplikacje otwierane linkiem (Signal, Spotify). Lista w config.json → aplikacje.
// Okna stron zostają w tle po zamknięciu, więc Mini-Agent widzi licznik nieprzeczytanych w tytule strony i macha.
const KATALOG = [
  { id: 'whatsapp', nazwa: 'WhatsApp', typ: 'web', url: 'https://web.whatsapp.com/' },
  { id: 'messenger', nazwa: 'Messenger', typ: 'web', url: 'https://www.messenger.com/' },
  { id: 'telegram', nazwa: 'Telegram', typ: 'web', url: 'https://web.telegram.org/a/' },
  { id: 'signal', nazwa: 'Signal', typ: 'link', url: 'sgnl://', pobierz: 'https://signal.org/download/' },
  { id: 'discord', nazwa: 'Discord', typ: 'web', url: 'https://discord.com/app' },
  { id: 'slack', nazwa: 'Slack', typ: 'web', url: 'https://app.slack.com/client' },
  { id: 'teams', nazwa: 'Microsoft Teams', typ: 'web', url: 'https://teams.microsoft.com/' },
  { id: 'outlook', nazwa: 'Outlook', typ: 'web', url: 'https://outlook.live.com/mail/' },
  // Google nie pozwala logować się w oknach wbudowanych w aplikacje – usługi Google otwieramy w przeglądarce
  { id: 'gmail', nazwa: 'Gmail', typ: 'link', url: 'https://mail.google.com/' },
  { id: 'kalendarz', nazwa: 'Kalendarz Google', typ: 'link', url: 'https://calendar.google.com/' },
  { id: 'instagram', nazwa: 'Instagram', typ: 'web', url: 'https://www.instagram.com/direct/inbox/' },
  { id: 'linkedin', nazwa: 'LinkedIn', typ: 'web', url: 'https://www.linkedin.com/messaging/' },
  { id: 'x', nazwa: 'X', typ: 'web', url: 'https://x.com/messages' },
  { id: 'chatgpt', nazwa: 'ChatGPT', typ: 'web', url: 'https://chatgpt.com/' },
  { id: 'claude', nazwa: 'Claude', typ: 'web', url: 'https://claude.ai/' },
  { id: 'spotify-app', nazwa: 'Spotify (aplikacja)', typ: 'link', url: 'spotify:', pobierz: 'https://www.spotify.com/download/' },
];
const DOMYSLNE_APLIKACJE = ['whatsapp', 'messenger', 'telegram', 'signal'];
const appWin = {};
const appUnread = {};
// Logowanie Google blokuje wbudowane przeglądarki („Ta przeglądarka lub aplikacja może nie być bezpieczna”).
// Nie obchodzimy tego: gdy okno trafia na accounts.google.com, usługa otwiera się w zwykłej przeglądarce.
const GOOGLE_LOGIN = /^https:\/\/accounts\.google\.com\//i;
const GOOGLE_SERWIS = /^https:\/\/([a-z]+\.)?(google\.com|youtube\.com)\//i;
function guardGoogleLogin(wc, onBlocked) {
  const h = (e, url) => { if (GOOGLE_LOGIN.test(url)) { e.preventDefault(); setImmediate(onBlocked); } };
  wc.on('will-navigate', h);
  wc.on('will-redirect', h);
}
// strony nie wpuszczają przeglądarki „Electron” – przedstawiamy się jak zwykły Chrome
const CHROME_UA = (() => {
  const os = process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7'
    : process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : 'X11; Linux x86_64';
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome} Safari/537.36`;
})();

function apps() {
  if (!Array.isArray(config.aplikacje)) {
    // pierwsze uruchomienie (albo ustawienia z 0.5.0): 4 komunikatory; „pilnuj w tle” przejęte ze starego klucza
    const wTle = new Set(((config.komunikatory || {}).wTle) || []);
    config.aplikacje = DOMYSLNE_APLIKACJE.map((id) => ({ ...KATALOG.find((k) => k.id === id), tlo: wTle.has(id) }));
    delete config.komunikatory;
  }
  for (const a of config.aplikacje) if (a.typ === 'web' && GOOGLE_SERWIS.test(a.url || '')) a.typ = 'link';
  return config.aplikacje;
}
const appById = (id) => apps().find((a) => a.id === id);

function slug(t) {
  return (t || 'aplikacja').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'aplikacja';
}

function openApp(id, show = true) {
  const a = appById(id);
  if (!a) return;
  if (a.typ === 'program') {
    shell.openPath(a.sciezka).then((err) => { if (err) send('say', `Nie mogę uruchomić ${a.nazwa}: ${err}`); });
    return;
  }
  if (a.typ === 'link') {
    const proto = a.url.split(':')[0] + ':';
    const ok = !/^https?:/.test(a.url) ? app.getApplicationNameForProtocol(proto) : true;
    shell.openExternal(ok ? a.url : (a.pobierz || a.url));
    if (!ok) send('say', `Nie widzę ${a.nazwa} na tym komputerze – otwieram stronę z instalatorem.`);
    return;
  }
  let w = appWin[id];
  if (!w || w.isDestroyed()) {
    w = new BrowserWindow({
      width: 1100, height: 780, show: false, title: a.nazwa, autoHideMenuBar: true,
      icon: path.join(ROOT, 'assets', 'icon.png'),
      webPreferences: { partition: `persist:${id}`, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    w.webContents.setUserAgent(CHROME_UA);
    w.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); w.hide(); } });
    const doPrzegladarki = () => {
      // Google odrzuca logowanie w oknie aplikacji: od teraz ta aplikacja otwiera się w przeglądarce
      a.typ = 'link';
      saveConfig();
      closeAppWindow(id);
      shell.openExternal(a.url);
      send('say', `Google nie pozwala logować się w moim okienku – ${a.nazwa} otwieram od teraz w Twojej przeglądarce.`);
      refreshMenu();
      pushAppsState();
    };
    guardGoogleLogin(w.webContents, doPrzegladarki);
    w.webContents.setWindowOpenHandler(({ url }) => {
      if (GOOGLE_LOGIN.test(url)) { setImmediate(doPrzegladarki); return { action: 'deny' }; }
      // okna logowania (Microsoft, Apple, Facebook) zostają w aplikacji, reszta linków idzie do przeglądarki
      if (/login\.microsoftonline|login\.live|appleid\.apple|facebook\.com\/login/i.test(url)) {
        return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: `persist:${id}` } } };
      }
      shell.openExternal(url);
      return { action: 'deny' };
    });
    w.on('page-title-updated', (_e, title) => {
      const m = title.match(/\((\d+)\)/);
      const n = m ? Number(m[1]) : 0;
      if (n > (appUnread[id] || 0)) {
        send('cmd', 'wave');
        send('say', `${a.nazwa}: ${n === 1 ? 'masz nowe powiadomienie' : `nieprzeczytane: ${n}`}!`);
      }
      appUnread[id] = n;
      refreshMenu();
    });
    w.loadURL(a.url, { userAgent: CHROME_UA });
    appWin[id] = w;
  }
  if (show) { w.show(); w.focus(); }
}

function closeAppWindow(id) {
  const w = appWin[id];
  if (w && !w.isDestroyed()) w.destroy();
  delete appWin[id];
  delete appUnread[id];
}

function setAppBackground(id, on) {
  const a = appById(id);
  if (!a || a.typ !== 'web') return;
  a.tlo = !!on;
  saveConfig();
  if (on) openApp(id, false); else closeAppWindow(id);
  refreshMenu();
}

function appsMenu() {
  return [
    ...apps().map((a) => {
      const n = appUnread[a.id] || 0;
      const label = `${a.nazwa}${n ? ` (${n})` : ''}`;
      if (a.typ !== 'web') return { label, click: () => openApp(a.id) };
      return {
        label,
        submenu: [
          { label: 'Otwórz', click: () => openApp(a.id) },
          { label: 'Pilnuj powiadomień w tle', type: 'checkbox', checked: !!a.tlo, click: (item) => setAppBackground(a.id, item.checked) },
        ],
      };
    }),
    { type: 'separator' },
    { label: 'Połącz aplikacje…', click: openAppsWindow },
  ];
}

// ---- Okno „Połącz aplikacje”
let appsWin = null;
function openAppsWindow() {
  if (appsWin && !appsWin.isDestroyed()) { appsWin.show(); appsWin.focus(); return; }
  appsWin = new BrowserWindow({
    width: 560, height: 720, title: 'Mini-Agent – połącz aplikacje', autoHideMenuBar: true,
    icon: path.join(ROOT, 'assets', 'icon.png'), backgroundColor: '#15161a',
    webPreferences: { preload: path.join(ROOT, 'preload-aplikacje.js'), contextIsolation: true, nodeIntegration: false },
  });
  appsWin.loadFile(path.join(ROOT, 'renderer', 'aplikacje.html'));
  appsWin.on('closed', () => { appsWin = null; });
}
function pushAppsState() {
  for (const w of [appsWin, wizardWin]) if (w && !w.isDestroyed()) w.webContents.send('apl-stan', appsState());
}
function appsState() {
  const have = new Set(apps().map((a) => a.id));
  return {
    aplikacje: apps().map((a) => ({ ...a, n: appUnread[a.id] || 0 })),
    katalog: KATALOG.filter((k) => !have.has(k.id)),
  };
}
function addApp(a) {
  let id = a.id || slug(a.nazwa);
  while (appById(id)) id += '-2';
  apps().push({ ...a, id });
  saveConfig();
  refreshMenu();
  return id;
}
ipcMain.on('open-apps', () => openAppsWindow());
ipcMain.handle('apl-stan', () => appsState());
ipcMain.handle('apl-dodaj-z-katalogu', (_e, id) => { const k = KATALOG.find((x) => x.id === id); if (k) addApp({ ...k, tlo: false }); });
ipcMain.handle('apl-dodaj-strone', (_e, { nazwa, url }) => {
  let u = (url || '').trim();
  if (u && !/^[a-z][\w+.-]*:/i.test(u)) u = `https://${u}`;
  if (!/^https?:\/\/\S+$/i.test(u)) return { ok: false, error: 'Podaj adres strony, np. https://mail.google.com' };
  const n = (nazwa || '').trim() || new URL(u).hostname.replace(/^www\./, '');
  addApp({ nazwa: n, typ: 'web', url: u, tlo: false });
  return { ok: true };
});
ipcMain.handle('apl-dodaj-program', async () => {
  const props = process.platform === 'darwin' ? ['openFile', 'treatPackageAsDirectory'] : ['openFile'];
  const filters = process.platform === 'win32' ? [{ name: 'Programy', extensions: ['exe', 'lnk', 'bat', 'cmd'] }]
    : process.platform === 'darwin' ? [{ name: 'Aplikacje', extensions: ['app'] }] : [];
  const r = await dialog.showOpenDialog({
    title: 'Wybierz program do podłączenia', properties: process.platform === 'darwin' ? ['openFile', 'openDirectory'] : props,
    defaultPath: process.platform === 'darwin' ? '/Applications' : undefined, filters,
  });
  if (r.canceled || !r.filePaths.length) return { ok: false };
  const f = r.filePaths[0];
  addApp({ nazwa: path.basename(f).replace(/\.(exe|lnk|app|bat|cmd)$/i, ''), typ: 'program', sciezka: f });
  return { ok: true };
});
ipcMain.handle('apl-usun', (_e, id) => {
  closeAppWindow(id);
  config.aplikacje = apps().filter((a) => a.id !== id);
  saveConfig();
  refreshMenu();
});
ipcMain.handle('apl-tlo', (_e, id, on) => setAppBackground(id, on));
ipcMain.handle('apl-otworz', (_e, id) => openApp(id));
ipcMain.handle('apl-przesun', (_e, id, dir) => {
  const list = apps();
  const i = list.findIndex((a) => a.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  [list[i], list[j]] = [list[j], list[i]];
  saveConfig();
  refreshMenu();
});
ipcMain.handle('apl-zmien-nazwe', (_e, id, nazwa) => {
  const a = appById(id);
  if (a && (nazwa || '').trim()) { a.nazwa = nazwa.trim(); saveConfig(); refreshMenu(); }
});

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

// Chowanie: postać klika w telefon, otwiera czarną dziurę i do niej wskakuje (renderer prosi potem o „schowaj-teraz”).
// Pojawianie: okno się pokazuje, otwiera się dziura i postać z niej wypada.
let hiding = null;
function hidePet() {
  if (!win || win.isDestroyed() || !win.isVisible() || hiding) return;
  send('cmd', 'zniknij');
  hiding = setTimeout(() => { hiding = null; if (win && !win.isDestroyed()) win.hide(); }, 6000);
  win.once('hide', () => { clearTimeout(hiding); hiding = null; });
}
function showPet() {
  if (!win || win.isDestroyed()) return;
  if (hiding) { clearTimeout(hiding); hiding = null; }
  win.showInactive();
  send('cmd', 'pojaw');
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

// ---- Klucze API: zaszyfrowane przez system (Windows DPAPI, Pęk kluczy na macOS) w config.json jako apiKeyEnc
function providerKey(prov) {
  if (prov.apiKeyEnc && safeStorage.isEncryptionAvailable()) {
    try { return safeStorage.decryptString(Buffer.from(prov.apiKeyEnc, 'base64')); } catch { /* inny komputer/konto */ }
  }
  return prov.apiKey || (prov.apiKeyEnv ? process.env[prov.apiKeyEnv] || '' : '');
}
function setProviderKey(prov, key) {
  delete prov.apiKey;
  delete prov.apiKeyEnc;
  if (!key) return;
  if (safeStorage.isEncryptionAvailable()) prov.apiKeyEnc = safeStorage.encryptString(key).toString('base64');
  else prov.apiKey = key; // Linux bez pęku kluczy: zwykły tekst w config.json użytkownika
}

// ---- Okno „Klucze i linki”
let settingsWin = null;
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({
    width: 560, height: 720, title: 'Mini-Agent – klucze i linki', autoHideMenuBar: true,
    icon: path.join(ROOT, 'assets', 'icon.png'), backgroundColor: '#15161a',
    webPreferences: { preload: path.join(ROOT, 'preload-ustawienia.js'), contextIsolation: true, nodeIntegration: false },
  });
  settingsWin.loadFile(path.join(ROOT, 'renderer', 'ustawienia.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
}
ipcMain.on('open-settings', () => openSettings());
ipcMain.handle('ust-link', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });

// ---- Kreator konfiguracji: przy pierwszym starcie i z menu. Czat AI (klucze API), aplikacje (logowania), muzyka.
let wizardWin = null;
function openWizard() {
  if (wizardWin && !wizardWin.isDestroyed()) { wizardWin.show(); wizardWin.focus(); return; }
  wizardWin = new BrowserWindow({
    width: 640, height: 760, title: 'Mini-Agent – konfiguracja', autoHideMenuBar: true,
    icon: path.join(ROOT, 'assets', 'icon.png'), backgroundColor: '#15161a',
    webPreferences: { preload: path.join(ROOT, 'preload-kreator.js'), contextIsolation: true, nodeIntegration: false },
  });
  wizardWin.loadFile(path.join(ROOT, 'renderer', 'kreator.html'));
  wizardWin.on('closed', () => { wizardWin = null; });
}
ipcMain.on('open-wizard', () => openWizard());
ipcMain.handle('kreator-koniec', () => {
  config.kreatorZrobiony = true;
  saveConfig();
  if (wizardWin && !wizardWin.isDestroyed()) wizardWin.close();
  send('say', 'Gotowe! Kliknij mnie, jak będziesz czegoś potrzebować.');
  send('cmd', 'wave');
});
ipcMain.handle('ust-dane', () => {
  const c = config.czat || {};
  return {
    dostawca: c.dostawca,
    szyfrowanie: safeStorage.isEncryptionAvailable(),
    dostawcy: Object.entries(c.dostawcy || {}).map(([k, p]) => ({
      key: k, nazwa: p.nazwa || k, baseUrl: p.baseUrl || '', model: p.model || '',
      maKlucz: !!providerKey(p), zEnv: !!(p.apiKeyEnv && process.env[p.apiKeyEnv] && !p.apiKeyEnc && !p.apiKey),
      wymagaKlucza: !!p.apiKeyEnv, link: p.link || '', rodzaj: p.rodzaj || 'api', pomoc: p.pomoc || '',
    })),
    playlista: (config.playlista || {}).url || '',
  };
});
ipcMain.handle('ust-zapisz', (_e, d) => {
  const c = config.czat || (config.czat = {});
  c.dostawcy = c.dostawcy || {};
  for (const [k, v] of Object.entries(d.dostawcy || {})) {
    const p = c.dostawcy[k];
    if (!p) continue;
    if (typeof v.baseUrl === 'string') p.baseUrl = v.baseUrl.trim();
    if (typeof v.model === 'string') p.model = v.model.trim();
    if (typeof v.apiKey === 'string') setProviderKey(p, v.apiKey.trim()); // '' = usuń klucz; undefined = bez zmian
  }
  if (d.dostawca && c.dostawcy[d.dostawca]) c.dostawca = d.dostawca;
  if (typeof d.playlista === 'string' && d.playlista.trim()) remember(d.playlista.trim());
  saveConfig();
  refreshMenu();
  return { ok: true };
});
ipcMain.handle('ust-test', async (_e, { key: k, baseUrl, model, apiKey }) => {
  const p = (config.czat.dostawcy || {})[k] || {};
  const url = (baseUrl || p.baseUrl || '').replace(/\/+$/, '');
  if (!url) return { ok: false, error: 'brak adresu' };
  const klucz = typeof apiKey === 'string' && apiKey ? apiKey : providerKey(p);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${url}/models`, { headers: klucz ? { Authorization: `Bearer ${klucz}` } : {}, signal: ctrl.signal });
    if (res.status === 401 || res.status === 403) return { ok: false, error: 'serwer odrzucił klucz (401/403)' };
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
    const j = await res.json().catch(() => ({}));
    const ids = (j.data || []).map((m) => m.id).slice(0, 8);
    const m = model || p.model;
    const ma = !m || !ids.length || ids.some((i) => i === m || i.endsWith(`/${m}`));
    return { ok: true, info: `połączono${ids.length ? ` – modele: ${ids.join(', ')}` : ''}${ma ? '' : ` (uwaga: brak „${m}” na liście)`}` };
  } catch (err) {
    const code = err.cause && err.cause.code;
    const msg = err.name === 'AbortError' ? 'brak odpowiedzi w 10 s (Tailscale włączony? serwer działa?)'
      : code === 'ENOTFOUND' ? 'nie znam tej nazwy serwera – sprawdź adres albo czy Tailscale jest włączony'
        : code === 'ECONNREFUSED' ? 'serwer odrzucił połączenie – czy usługa działa i nasłuchuje na tym porcie?'
          : `nie mogę się połączyć (${code || err.message})`;
    return { ok: false, error: msg };
  } finally { clearTimeout(timer); }
});

// ---- Czat: dowolny serwer zgodny z OpenAI /chat/completions (Ollama, Gemini, OpenRouter…)
ipcMain.handle('chat', async (event, { id, messages }) => {
  const c = config.czat || {};
  const providers = c.dostawcy || {};
  const prov = providers[c.dostawca] || Object.values(providers)[0];
  if (!prov) return { ok: false, error: 'Brak dostawcy czatu w config.json' };

  if (!prov.baseUrl) return { ok: false, error: 'Brak adresu serwera – uzupełnij go w menu → „Klucze i linki”' };
  if (!prov.model) return { ok: false, error: 'Brak nazwy modelu/agenta – uzupełnij ją w menu → „Klucze i linki” („Sprawdź połączenie” pokaże dostępne)' };
  const key = providerKey(prov);
  if (prov.apiKeyEnv && !key) {
    return { ok: false, error: `Brak klucza API – wpisz go w menu → „Klucze i linki” (albo w zmiennej ${prov.apiKeyEnv})` };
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
    { label: 'Muzyka – wybierz, z czego gra…', click: openMusicPanel },
    { label: 'Fikołek!', click: () => send('cmd', 'flip') },
    { label: 'Gwiazda!', click: () => send('cmd', 'gwiazda') },
    { label: 'Odpocznij / wstań (medytacja)', click: () => send('cmd', 'medytuj') },
    { label: 'Oprzyj się o krawędź / wstań', click: () => send('cmd', 'oprzyj') },
    { label: 'Aplikacje', submenu: appsMenu() },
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
    { label: 'Muzyka z serwisu', submenu: SERWISY.map(([nazwa, u]) => ({ label: nazwa, click: () => startPlaylist(true, u) })) },
    { label: 'Wklej link do playlisty (ze schowka)', click: () => setPlaylist(clipboard.readText()) },
    { label: 'Pokaż odtwarzacz (następny utwór, głośność)', enabled: !!player, click: () => player && player.show() },
    {
      label: 'Tańcz, gdy w komputerze gra muzyka', type: 'checkbox', checked: menuState.listen,
      click: (item) => { menuState.listen = item.checked; send('cmd', item.checked ? 'listen-on' : 'listen-off'); },
    },
    { type: 'separator' },
    {
      label: 'Schowaj / pokaż',
      click: () => { if (win.isVisible() && !hiding) hidePet(); else showPet(); },
    },
    { type: 'separator' },
    { label: 'Kreator konfiguracji…', click: openWizard },
    { label: 'Klucze i linki…', click: openSettings },
    { label: 'Wybierz model 3D…', click: chooseModel },
    { label: 'Otwórz folder ustawień, muzyki i modelu', click: () => shell.openPath(DATA) },
    { label: 'Uruchom ponownie (wczytaj ustawienia)', click: () => { app.relaunch(); app.exit(0); } },
    ...(app.isPackaged && process.platform !== 'linux' ? [{
      label: process.platform === 'darwin' ? 'Uruchamiaj razem z macOS' : 'Uruchamiaj razem z Windows', type: 'checkbox',
      checked: app.getLoginItemSettings().openAtLogin,
      click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }),
    }] : []),
    { label: `Zamknij Mini-Agenta (${process.platform === 'darwin' ? '⌘⌥Q' : 'Ctrl+Alt+Q'})`, click: () => app.quit() },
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

function refreshMenu() { if (tray) tray.setContextMenu(buildMenu()); pushMusicState(); pushAppsState(); }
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
  tray.setToolTip('Mini-Agent');
  tray.setContextMenu(buildMenu());
  tray.on('click', () => send('cmd', 'chat'));
  // awaryjne zamknięcie z klawiatury, gdy ikona w zasobniku jest schowana
  globalShortcut.register('CommandOrControl+Alt+Q', () => app.quit());

  const start = () => { createWindow(); if (!config.kreatorZrobiony) setTimeout(openWizard, 2500); setTimeout(() => apps().filter((a) => a.tlo && a.typ === 'web').forEach((a) => openApp(a.id, false)), 4000); };
  if (process.platform === 'linux') setTimeout(start, 300); else start();

  screen.on('display-metrics-changed', fitToWorkArea);
  screen.on('display-added', fitToWorkArea);
  screen.on('display-removed', fitToWorkArea);
});

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { app.isQuitting = true; });
app.on('will-quit', () => globalShortcut.unregisterAll());
