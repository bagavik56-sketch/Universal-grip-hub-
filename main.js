rsal Grip Hub (UGH · All Mouse Script Control) — Electron main process. Owns profiles, Lua sandboxes, HID bridge and foreground switching.
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog, shell, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn, execFileSync } = require('child_process');
const { resolveKey } = require('./src/keymap');
const { planEvent, BUTTON_BIT } = require('./src/event-map');
const { LuaEngine } = require('./src/lua-engine');
const { scanInstalledApps } = require('./src/scanner');
const { scanDevices, dpiSpeedFor } = require('./src/devices');

const root = __dirname;
// Renamed from Universal G HUB: carry the existing profiles and caches into the new userData folder.
const appData = app.getPath('appData');
const userData = path.join(appData, 'universal-grip-hub');
const legacyUserData = path.join(appData, 'universal-g-hub');
if (!fs.existsSync(path.join(userData, 'profiles.json')) && fs.existsSync(path.join(legacyUserData, 'profiles.json'))) {
  fs.mkdirSync(userData, { recursive: true });
  for (const name of ['profiles.json', 'apps-cache.json', 'icon-cache.json']) {
    const from = path.join(legacyUserData, name);
    if (fs.existsSync(from)) fs.copyFileSync(from, path.join(userData, name));
  }
}
app.setPath('userData', userData);
const configPath = path.join(userData, 'profiles.json');
const resourceRoot = app.isPackaged ? process.resourcesPath : root;
const helperSource = path.join(resourceRoot, 'native', 'InputHelper.cs');
const helperDll = path.join(resourceRoot, 'native', 'InputHelper.dll');
const defaultProfilePath = path.join(resourceRoot, 'default-profiles.json');
const appIconPath = path.join(resourceRoot, 'icon.png');
const appsCachePath = path.join(userData, 'apps-cache.json');
const iconCachePath = path.join(userData, 'icon-cache.json');

let win, tray, helper, config, activeProfileId, lua, helperReady = false;
let logBuffer = [];
let calibration = false;
let scanCache = [];
let deviceCache = [];
let rawDeviceInfo = {};
let lastDeviceSignature = '';
let lastInputDevice = null;
let gbindCapture = null;
const inputState = { buttons: 0, mods: '000000000000', x: 0, y: 0, layer: 'default', extraButtons: {}, pointerSpeed: 10 };
let pointerSpeedBaseline = null;

function loadConfig() {
  if (!fs.existsSync(configPath)) {
    fs.mkdirSync(userData, { recursive: true });
    fs.writeFileSync(configPath, fs.readFileSync(defaultProfilePath));
  }
  const raw = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  raw.settings = raw.settings || {};
  raw.profiles = raw.profiles || [];
  for (const p of raw.profiles) {
    p.dpi = p.dpi || { levels: [400, 800, 1600, 3200, 6400, 12800], index: 1 };
    p.rgb = p.rgb || { enabled: false, color: '#00B8FC', mode: 'static' };
  }
  if (!raw.profiles.some(p => p.id === raw.activeProfileId)) raw.activeProfileId = raw.profiles[0]?.id || 'desktop';
  return raw;
}
function saveConfig() {
  fs.mkdirSync(userData, { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2));
}
function active() { return config.profiles.find(p => p.id === activeProfileId) || config.profiles[0]; }
const FALLBACK_DEVICE = {
  name: 'Universal Mouse', buttons: 5, rgb: false,
  dpi: { min: 400, max: 3200, levels: [400, 800, 1600, 3200], base: 3200 }
};
function deviceInfo() {
  const id = config?.settings?.activeDeviceId;
  return deviceCache.find(d => d.id === id) || FALLBACK_DEVICE;
}
function clampDpiValue(value, info = deviceInfo()) {
  return Math.max(info.dpi.min, Math.min(info.dpi.max, Math.round((Number(value) || info.dpi.min) / 100) * 100));
}
function clampDpiLevels(levels, info = deviceInfo()) {
  const out = [];
  for (const v of Array.isArray(levels) ? levels : info.dpi.levels) {
    const clamped = clampDpiValue(v, info);
    if (!out.includes(clamped)) out.push(clamped);
  }
  return out.length ? out : info.dpi.levels.slice();
}
function dpiOf(profile = active()) {
  const info = deviceInfo();
  profile.dpi = profile.dpi || { levels: info.dpi.levels.slice(), index: 1 };
  if (!Array.isArray(profile.dpi.levels) || profile.dpi.levels.length < 2) profile.dpi.levels = info.dpi.levels.slice();
  profile.dpi.levels = clampDpiLevels(profile.dpi.levels, info);
  profile.dpi.index = Math.max(1, Math.min(profile.dpi.levels.length, profile.dpi.index || 1));
  return profile.dpi;
}
function applyDpiToSystem() {
  const d = dpiOf();
  const info = deviceInfo();
  const current = d.levels[d.index - 1] || info.dpi.base;
  const speed = dpiSpeedFor(current, info);
  sendHelper('dpispeed|' + speed);
  return speed;
}

function loadScanCache() {
  try {
    const raw = JSON.parse(fs.readFileSync(appsCachePath, 'utf8'));
    if (Array.isArray(raw.apps)) { scanCache = raw.apps; return raw.scannedAt || 0; }
  } catch (_) {}
  return 0;
}
function saveScanCache() {
  try { fs.writeFileSync(appsCachePath, JSON.stringify({ scannedAt: Date.now(), apps: scanCache })); } catch (_) {}
}
let iconCache = {};
function loadIconCache() {
  try { iconCache = JSON.parse(fs.readFileSync(iconCachePath, 'utf8')) || {}; } catch (_) { iconCache = {}; }
}
function saveIconCache() {
  try { fs.writeFileSync(iconCachePath, JSON.stringify(iconCache)); } catch (_) {}
}

function appendLog(line) {
  logBuffer.push(line);
  if (logBuffer.length > 600) logBuffer.shift();
  if (win && !win.isDestroyed()) win.webContents.send('lua:log', line);
}

function helperScript() {
  if (fs.existsSync(helperDll)) {
    const dll = helperDll.replace(/'/g, "''");
    return `Add-Type -Path '${dll}'; [UniversalGHub.HelperForm]::Main()`;
  }
  const src = helperSource.replace(/'/g, "''");
  return `Add-Type -Path '${src}' -ReferencedAssemblies System.Windows.Forms,System.Drawing; [UniversalGHub.HelperForm]::Main()`;
}

function displayGeometry() {
  const displays = screen.getAllDisplays();
  const left = Math.min(...displays.map(d => d.bounds.x));
  const top = Math.min(...displays.map(d => d.bounds.y));
  const right = Math.max(...displays.map(d => d.bounds.x + d.bounds.width));
  const bottom = Math.max(...displays.map(d => d.bounds.y + d.bounds.height));
  return { left, top, right, bottom, primary: screen.getPrimaryDisplay().bounds };
}
function clamp65535(v) { return Math.max(0, Math.min(65535, Math.round(v))); }
function normalizedPoint(px, py) {
  const g = displayGeometry();
  return {
    x: clamp65535(((px - g.left) / Math.max(1, g.right - g.left)) * 65535),
    y: clamp65535(((py - g.top) / Math.max(1, g.bottom - g.top)) * 65535)
  };
}

function sendHelper(line) {
  if (!helper || helper.killed || !helper.stdin.writable) return;
  helper.stdin.write(line + '\n');
}

function pushBindings(profile) {
  if (!helperReady) return;
  sendHelper('clearbinds');
  for (const layer of ['default', 'gshift']) {
    const map = profile.layers?.[layer] || {};
    for (const [button, binding] of Object.entries(map)) {
      if (!binding || binding.type === 'none' || binding.type === 'pass') continue;
      sendHelper(`bind|${layer}|${button}|${binding.type}|${binding.data || ''}`);
    }
  }
  const gshift = ['mouse1', 'mouse2'].includes(profile.gshiftButton) ? '' : (profile.gshiftButton || '');
  sendHelper('gshift|' + gshift);
  const selected = config?.settings?.activeDeviceId && deviceCache.find(d => d.id === config.settings.activeDeviceId);
  sendHelper('target|' + (config?.settings?.deviceFilter && selected ? selected.id : ''));
  sendHelper('calibrate|' + (calibration ? '1' : '0'));
}

function macroString(macro) {
  if (!macro || !Array.isArray(macro.steps)) return '';
  return macro.steps.map(step => {
    if (step.type === 'delay') return 'S' + Math.max(0, Math.min(60000, step.ms || 0));
    const key = resolveKey(step.key);
    if (!key) return '';
    return (step.action === 'up' ? 'U' : 'D') + key.scan + ',' + key.ext;
  }).filter(Boolean).join(';');
}

function startHelper() {
  if (!fs.existsSync(helperSource)) { appendLog('[helper] source missing: ' + helperSource); return; }
  const powershell = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  helper = spawn(powershell, ['-STA', '-NoProfile', '-NonInteractive', '-Command', helperScript()], {
    cwd: app.isPackaged ? process.resourcesPath : root, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
  });
  let buf = '';
  helper.stdout.on('data', chunk => {
    buf += chunk.toString();
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
      if (line) handleHelperLine(line.split('|'));
    }
  });
  helper.stderr.on('data', d => appendLog('[helper] ' + d.toString().trim()));
  helper.on('exit', (code) => {
    helperReady = false;
    if (!app.isQuitting) { appendLog('[helper] exited (' + code + ')'); setTimeout(startHelper, 800); }
  });
}

function handleHelperLine(p) {
  switch (p[0]) {
    case 'ready':
      helperReady = true;
      appendLog('[helper] HID bridge ready (INPUT struct ' + p[1] + ' bytes)');
      pushBindings(active());
      sendHelper('devinfo');
      broadcast();
      break;
    case 'devinfo': {
      if (p.length >= 4) {
        rawDeviceInfo[p[1] + ':' + p[2]] = { buttons: Number(p[3]) || 0, rawName: p.slice(4).join('|') };
        refreshDevices();
      }
      break;
    }
    case 'evt': {
      const button = p[1], down = p[2] === '1', layer = p[3] || 'default';
      inputState.layer = layer;
      // Apply physical state immediately; the helper's 30 ms poll arrives too late for OnEvent.
      const bit = BUTTON_BIT[button];
      if (bit != null) inputState.buttons = down ? (inputState.buttons | (1 << bit)) : (inputState.buttons & ~(1 << bit));
      if (win && !win.isDestroyed()) win.webContents.send('button:activity', { button, down, layer });
      if (calibration && win) win.webContents.send('calib:button', button);
      if (down && gbindCapture) {
        const capture = gbindCapture;
        gbindCapture = null;
        const p = active();
        p.layers = p.layers || { default: {}, gshift: {} };
        p.layers[capture.layer] = p.layers[capture.layer] || {};
        p.layers[capture.layer][button] = { type: 'gbutton', data: String(capture.target) };
        saveConfig(); pushBindings(p); broadcast();
        if (win && !win.isDestroyed()) win.webContents.send('gkey:captured', { button, target: capture.target, layer: capture.layer });
        appendLog(`[bind] ${button} → G${capture.target} (${capture.layer})`);
      }
      const ownBinding = active()?.layers?.[layer]?.[button];
      if (down && ownBinding?.type === 'launch' && ownBinding.data) {
        try {
          const child = spawn(ownBinding.data, [], { cwd: path.dirname(ownBinding.data), detached: true, windowsHide: true, stdio: 'ignore' });
          child.unref();
        } catch (e) { appendLog('[launch] ' + e.message); }
      }
      const plan = planEvent(button, ownBinding, active()?.gshiftButton || '', !!config?.settings?.gEmulation);
      if (plan.suppressed || (plan.g == null && plan.mouse == null && !plan.m)) break;
      const wheel = button.startsWith('wheel') || button.startsWith('tilt');
      const family = plan.g != null ? 'gbutton' : 'mouse';
      const dispatchOptions = { allowPrimary: plan.g != null };
      if (plan.g != null) lua?.dispatch(down ? 'G_PRESSED' : 'G_RELEASED', plan.g, family, dispatchOptions);
      if (plan.m) lua?.dispatch(down ? 'M_PRESSED' : 'M_RELEASED', plan.m, family, dispatchOptions);
      if (plan.mouse != null) {
        lua?.dispatch(down ? 'MOUSE_BUTTON_PRESSED' : 'MOUSE_BUTTON_RELEASED', plan.mouse, family, dispatchOptions);
        if (wheel && down) lua?.dispatch('MOUSE_BUTTON_RELEASED', plan.mouse, family, dispatchOptions);
      }
      break;
    }
    case 'state':
      inputState.mods = p[1] || '';
      inputState.buttons = parseInt(p[2], 10) || 0;
      const norm = normalizedPoint(parseInt(p[3], 10) || 0, parseInt(p[4], 10) || 0);
      inputState.x = norm.x;
      inputState.y = norm.y;
      inputState.layer = p[5] || 'default';
      inputState.pointerSpeed = parseInt(p[6], 10) || 10;
      if (pointerSpeedBaseline == null) pointerSpeedBaseline = inputState.pointerSpeed;
      break;
    case 'fg': {
      const exe = p.slice(1).join('|');
      if (!exe) break;
      if (config.settings.persistentProfile) {
        const keep = config.settings.persistentProfileId;
        if (keep && keep !== activeProfileId) switchProfile(keep, true);
        break;
      }
      const match = findProfileForExe(exe);
      if (match && match.id !== activeProfileId && !isProfileLocked(active())) switchProfile(match.id, true);
      break;
    }
    case 'profilecycle': cycleProfile(); break;
    case 'dpistep': {
      const d = dpiOf();
      const delta = p[1] === 'down' ? -1 : p[1] === 'cycle' ? 1 : 1;
      d.index = p[1] === 'cycle'
        ? (d.index % d.levels.length) + 1
        : Math.max(1, Math.min(d.levels.length, d.index + delta));
      config.dpiNotice = d.levels[d.index - 1];
      saveConfig(); broadcast();
      const btn = p[2] || '';
      if (btn && win && !win.isDestroyed()) {
        win.webContents.send('button:activity', { button: btn, down: true, layer: 'default' });
        setTimeout(() => { if (win && !win.isDestroyed()) win.webContents.send('button:activity', { button: btn, down: false, layer: 'default' }); }, 160);
        appendLog(`[button] ${btn} → DPI ${config.dpiNotice}`);
      }
      setTimeout(() => { delete config.dpiNotice; }, 1200);
      break;
    }
    case 'dev': {
      const next = { vid: p[1] || '', pid: p[2] || '', name: p.slice(3).join('|') };
      const changed = !lastInputDevice || lastInputDevice.vid !== next.vid || lastInputDevice.pid !== next.pid;
      lastInputDevice = next;
      if (changed) { refreshDevices(); broadcast(); }
      break;
    }
    case 'calib': if (win) win.webContents.send('calib:button', p[1]); break;
    case 'calibdone':
      if (config.settings.calibration) {
        config.settings.calibration = false;
        saveConfig(); broadcast();
      }
      if (win && !win.isDestroyed()) win.webContents.send('calib:done');
      break;
    case 'fatal': appendLog('[helper] fatal: ' + p.slice(1).join('|')); break;
  }
}

function findProfileForExe(exePath) {
  const normalized = String(exePath).toLowerCase().replace(/\//g, '\\');
  return config.profiles.find(p => (p.apps || []).some(a => {
    const target = String(a.exe || a.path || '').toLowerCase().replace(/\//g, '\\');
    return target && (target === normalized || normalized.endsWith('\\' + path.basename(target)));
  }));
}
function isProfileLocked(p) { return !!(p && p.locked); }

function switchProfile(id, auto = false) {
  const profile = config.profiles.find(p => p.id === id);
  if (!profile || id === activeProfileId) return;
  const previous = active();
  if (previous && lua) lua.deactivate(previous.name);
  activeProfileId = id;
  config.activeProfileId = id;
  saveConfig();
  lua = new LuaEngine(luaHost);
  lua.load(profile);
  pushBindings(profile);
  if (win && !win.isDestroyed()) win.webContents.send('profile:switched', { id, auto, name: profile.name });
  updateTray();
}

function cycleProfile() {
  const i = config.profiles.findIndex(p => p.id === activeProfileId);
  const next = config.profiles[(i + 1) % config.profiles.length];
  if (next) switchProfile(next.id);
}

const luaHost = {
  inputState,
  send: sendHelper,
  log: appendLog,
  clearLog: () => { logBuffer = []; if (win) win.webContents.send('lua:clear'); },
  macro: (name, phase) => {
    const macro = active()?.macros?.find(m => m.name === name || m.id === name);
    if (!macro) return;
    const encoded = macroString(macro);
    if (phase === 'play') sendHelper('macro|' + encoded);
    else if (phase === 'press') sendHelper('macro|' + encoded.split(';').filter(s => s.startsWith('D')).join(';'));
    else if (phase === 'release') sendHelper('macro|' + encoded.split(';').filter(s => s.startsWith('U')).join(';'));
    else if (phase === 'abort') sendHelper('abort');
  },
  cycleProfile,
  getDpi: () => dpiOf(),
  setDpiIndex: (index) => {
    const d = dpiOf();
    d.index = Math.max(1, Math.min(d.levels.length, parseInt(index, 10) || 1));
    saveConfig(); applyDpiToSystem(); broadcast(); return d.levels[d.index - 1];
  },
  setDpiTable: (levels, index) => {
    const d = dpiOf();
    d.levels = clampDpiLevels(levels).slice(0, 8);
    d.index = Math.max(1, Math.min(d.levels.length, parseInt(index, 10) || 1));
    saveConfig(); applyDpiToSystem(); broadcast(); return d.levels[d.index - 1];
  },
  moveMouseVirtual: (x, y) => {
    const g = displayGeometry();
    const px = g.left + (clamp65535(x) / 65535) * (g.right - g.left);
    const py = g.top + (clamp65535(y) / 65535) * (g.bottom - g.top);
    const primary = g.primary;
    sendHelper('moveabs|' + clamp65535(((px - primary.x) / Math.max(1, primary.width)) * 65535)
      + '|' + clamp65535(((py - primary.y) / Math.max(1, primary.height)) * 65535));
  }
};

function broadcast() {
  if (win && !win.isDestroyed()) win.webContents.send('app:updated', publicState());
}
function publicState() {
  return {
    config, activeProfileId, helperReady, calibration,
    logs: logBuffer.slice(-200), apps: scanCache, devices: deviceCache,
    activeDeviceId: config?.settings?.activeDeviceId || null,
    dpiNotice: config?.dpiNotice || null,
    gkeyListening: gbindCapture,
    lastInputDevice,
    runtime: { version: app.getVersion(), electron: process.versions.electron }
  };
}

async function scanApps(options = {}) {
  if (!options.force && scanCache.length) return scanCache;
  appendLog('[scan] discovering installed games and applications…');
  scanCache = await scanInstalledApps();
  saveScanCache();
  if (win && !win.isDestroyed()) win.webContents.send('scan:done', scanCache);
  appendLog('[scan] ' + scanCache.length + ' launchers/games found');
  return scanCache;
}

function updateTray() {
  if (!tray) return;
  const p = active();
  tray.setToolTip('Universal Grip Hub — ' + (p ? p.name : 'no profile'));
  const items = config.profiles.map(profile => ({
    label: (profile.id === activeProfileId ? '● ' : '   ') + profile.name,
    click: () => switchProfile(profile.id)
  }));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Universal Grip Hub', enabled: false },
    { type: 'separator' },
    ...items,
    { type: 'separator' },
    { label: 'Show window', click: () => { win?.show(); win?.focus(); } },
    { label: 'Scan apps', click: () => scanApps() },
    { type: 'separator' },
    { label: 'Exit', click: () => { app.isQuitting = true; app.quit(); } }
  ]));
}

function initTray() {
  if (tray) return;
  try {
    const image = fs.existsSync(appIconPath)
      ? nativeImage.createFromPath(appIconPath).resize({ width: 16, height: 16 })
      : nativeImage.createEmpty();
    tray = new Tray(image);
    updateTray();
  } catch (_) {}
}

function ensurePhysicalDpiBinding() {
  const info = deviceCache.find(d => d.id === config?.settings?.activeDeviceId) || deviceCache[0];
  const dpiButton = info?.buttonList?.find(b => /dpi/i.test(b.name || ''));
  if (!dpiButton) return;
  let changed = false;
  for (const p of config?.profiles || []) {
    p.layers = p.layers || { default: {}, gshift: {} };
    p.layers.default = p.layers.default || {};
    if (!p.layers.default[dpiButton.id]) {
      p.layers.default[dpiButton.id] = { type: 'dpi', data: 'cycle' };
      changed = true;
    }
  }
  if (changed) { saveConfig(); pushBindings(active()); }
}

function refreshDevices() {
  deviceCache = scanDevices(rawDeviceInfo, config?.settings?.buttonOverrides || {});
  ensurePhysicalDpiBinding();
  if (config?.settings?.activeDeviceId === undefined) {
    const preferred = deviceCache.find(d => d.profile === 'harpy') || deviceCache[0];
    if (preferred) {
      config.settings.activeDeviceId = preferred.id;
      config.settings.deviceLabel = preferred.name;
      saveConfig();
    }
  }
  const signature = deviceCache.map(d => d.id + ':' + d.buttons).join(',');
  const changed = signature !== lastDeviceSignature;
  lastDeviceSignature = signature;
  dpiOf();
  if (changed) {
    appendLog('[device] hardware set: ' + (deviceCache.map(d => d.name).join(', ') || 'none'));
    if (win && !win.isDestroyed()) win.webContents.send('devices:updated', deviceCache);
    broadcast();
  }
  return deviceCache;
}

function scheduleScanRefresh() {
  const last = loadScanCache();
  if (last && Date.now() - last < 24 * 60 * 60 * 1000) return;
  setTimeout(() => scanApps({ force: true }), 12000).unref?.();
}

async function createWindow() {
  const icon = fs.existsSync(appIconPath) ? nativeImage.createFromPath(appIconPath) : nativeImage.createEmpty();
  win = new BrowserWindow({
    width: 1320, height: 840, minWidth: 1024, minHeight: 660,
    backgroundColor: '#000000', show: false, icon, frame: false,
    title: 'Universal Grip Hub',
    webPreferences: { preload: path.join(root, 'src', 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: false }
  });
  win.loadFile(path.join(root, 'src', 'index.html'));
  win.once('ready-to-show', () => {
    win.show();
    setImmediate(() => {
      refreshDevices(); startHelper(); initTray(); scheduleScanRefresh();
      setInterval(refreshDevices, 4000).unref?.();
    });
  });
  win.on('close', (e) => {
    if (!app.isQuitting && config.settings.minimizeToTray) {
      e.preventDefault(); win.hide();
    }
  });
  win.on('closed', () => { win = null; });
}

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  loadIconCache();
  loadScanCache();
  config = loadConfig();
  activeProfileId = config.activeProfileId;
  lua = new LuaEngine(luaHost);
  lua.load(active());
  await createWindow();
  app.setLoginItemSettings({ openAtLogin: !!config.settings.startOnLogin, path: app.getPath('exe') });
});

app.on('window-all-closed', () => { if (process.platform !== 'win32') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); else win?.show(); });
app.on('before-quit', () => {
  app.isQuitting = true;
  if (pointerSpeedBaseline != null) sendHelper('dpispeed|' + pointerSpeedBaseline);
  sendHelper('exit');
});

ipcMain.on('ui:ready', (e) => { e.reply('app:updated', publicState()); appendLog('[app] Universal Grip Hub ready'); });

ipcMain.handle('app:action', async (event, action, payload = {}) => {
  switch (action) {
    case 'set-active': switchProfile(payload.id); return publicState();
    case 'cycle': cycleProfile(); return publicState();
    case 'set-setting': {
      config.settings[payload.key] = payload.value;
      if (payload.key === 'startOnLogin') app.setLoginItemSettings({ openAtLogin: !!payload.value, path: app.getPath('exe') });
      saveConfig(); pushBindings(active()); broadcast(); return publicState();
    }
    case 'calibrate':
      calibration = !!payload.value;
      sendHelper('calibrate|' + (calibration ? '1' : '0'));
      broadcast(); return publicState();
    case 'set-gshift':
      if (payload.button === 'mouse1' || payload.button === 'mouse2') return publicState();
      active().gshiftButton = payload.button;
      saveConfig(); pushBindings(active()); broadcast(); return publicState();
    case 'gkey:listen':
      gbindCapture = payload.cancel ? null : { target: Math.max(1, Math.min(18, parseInt(payload.target, 10) || 1)), layer: payload.layer === 'gshift' ? 'gshift' : 'default' };
      broadcast();
      return publicState();
    case 'set-binding': {
      const p = active();
      p.layers = p.layers || { default: {}, gshift: {} };
      p.layers[payload.layer] = p.layers[payload.layer] || {};
      p.layers[payload.layer][payload.button] = payload.binding;
      saveConfig(); pushBindings(p); broadcast(); return publicState();
    }
    case 'add-profile': {
      const profile = {
        id: 'p_' + Date.now().toString(36), name: payload.name || 'New Profile',
        icon: payload.icon || null, apps: payload.exe ? [{ name: payload.name, exe: payload.exe }] : [],
        locked: false, subProfiles: [],
        layers: JSON.parse(JSON.stringify(config.profiles[0].layers)),
        gshiftButton: config.profiles[0].gshiftButton || 'mouse4',
        macros: [], scripts: [], activeScriptId: null
      };
      config.profiles.push(profile); saveConfig(); switchProfile(profile.id); return publicState();
    }
    case 'add-subprofile': {
      const source = config.profiles.find(p => p.id === payload.id);
      if (!source) return publicState();
      const clone = JSON.parse(JSON.stringify(source));
      clone.id = 'p_' + Date.now().toString(36);
      clone.name = payload.name || (source.name + ' — Sub-profile');
      clone.locked = false;
      clone.subProfiles = [];
      config.profiles.push(clone);
      source.subProfiles.push(clone.id);
      saveConfig(); switchProfile(clone.id); return publicState();
    }
    case 'add-app-to-profile': {
      const p = config.profiles.find(x => x.id === payload.profileId);
      if (p && payload.exe && !(p.apps || []).some(a => a.exe === payload.exe)) {
        p.apps.push({ name: payload.name, exe: payload.exe }); saveConfig(); broadcast();
      }
      return publicState();
    }
    case 'update-profile': {
      Object.assign(active(), payload.patch); saveConfig(); broadcast(); updateTray(); return publicState();
    }
    case 'delete-profile': {
      if (config.profiles.length <= 1) return publicState();
      config.profiles = config.profiles.filter(p => p.id !== payload.id);
      if (activeProfileId === payload.id) activeProfileId = config.profiles[0].id;
      config.activeProfileId = activeProfileId; saveConfig();
      switchProfile(activeProfileId); return publicState();
    }
    case 'save-script': {
      const p = config.profiles.find(x => x.id === payload.profileId) || active();
      const script = p.scripts.find(s => s.id === payload.scriptId);
      if (script) { script.name = payload.name || script.name; script.content = payload.content; }
      else p.scripts.push({ id: payload.scriptId || 's_' + Date.now().toString(36), name: payload.name || 'script.lua', content: payload.content });
      p.activeScriptId = payload.scriptId || p.activeScriptId;
      saveConfig();
      if (p.id === activeProfileId) { lua.load(p); appendLog('[lua] reloaded ' + (script?.name || 'script') + ' (Ctrl+S)'); }
      broadcast(); return publicState();
    }
    case 'create-script': {
      const p = active();
      const id = 's_' + Date.now().toString(36);
      p.scripts.push({ id, name: payload.name || 'new.lua', content: 'function OnEvent(event, arg, family)\nend\n' });
      p.activeScriptId = id; saveConfig(); lua.load(p); broadcast(); return publicState();
    }
    case 'select-script': {
      const p = active(); p.activeScriptId = payload.id; saveConfig(); lua.load(p); broadcast(); return publicState();
    }
    case 'run-script': lua.load(active()); return publicState();
    case 'delete-script': {
      const p = active(); p.scripts = p.scripts.filter(s => s.id !== payload.id);
      if (p.activeScriptId === payload.id) p.activeScriptId = p.scripts[0]?.id || null;
      saveConfig(); lua.load(p); broadcast(); return publicState();
    }
    case 'save-macro': {
      const p = active(); p.macros = p.macros || [];
      const found = p.macros.find(m => m.id === payload.macro.id);
      if (found) Object.assign(found, payload.macro); else p.macros.push(payload.macro);
      saveConfig(); pushBindings(p); broadcast(); return publicState();
    }
    case 'scan': await scanApps({ force: true }); return publicState();
    case 'dpi:set-index': {
      const d = dpiOf();
      d.index = Math.max(1, Math.min(d.levels.length, parseInt(payload.index, 10) || 1));
      saveConfig(); applyDpiToSystem(); broadcast(); return publicState();
    }
    case 'dpi:step': {
      const d = dpiOf();
      const step = payload.direction === 'down' ? -1 : 1;
      d.index = Math.max(1, Math.min(d.levels.length, d.index + step));
      saveConfig(); applyDpiToSystem(); broadcast(); return publicState();
    }
    case 'dpi:set-levels': {
      const d = dpiOf();
      d.levels = clampDpiLevels(Array.isArray(payload.levels) ? payload.levels : String(payload.levels || '').split(/[,\s]+/)).slice(0, 8);
      d.index = Math.min(d.index, d.levels.length);
      saveConfig(); applyDpiToSystem(); broadcast(); return publicState();
    }
    case 'devices:refresh': refreshDevices(); return publicState();
    case 'set-device-buttons': {
      const id = String(payload?.id || '');
      const count = Math.max(3, Math.min(32, Number(payload?.count) || 5));
      if (id) {
        config.settings.buttonOverrides = config.settings.buttonOverrides || {};
        config.settings.buttonOverrides[id] = count;
        saveConfig(); refreshDevices(); broadcast();
      }
      return publicState();
    }
    case 'set-active-device':
      config.settings.activeDeviceId = payload.id || null;
      config.settings.deviceLabel = payload.name || null;
      saveConfig(); pushBindings(active()); broadcast(); return publicState();
    case 'icon': {
      if (!payload.path) return null;
      const key = String(payload.path).toLowerCase();
      if (iconCache[key]) return iconCache[key];
      try {
        const img = await app.getFileIcon(payload.path);
        const url = img.isEmpty() ? null : img.toDataURL();
        if (url) { iconCache[key] = url; saveIconCache(); }
        return url;
      } catch (_) { return null; }
    }
    case 'open-external': shell.openExternal(payload.url); return true;
    case 'clear-log': appendLog(''); if (win) win.webContents.send('lua:clear'); return true;
    case 'exit': app.isQuitting = true; app.quit(); return true;
    case 'minimize': win?.hide(); return true;
    case 'maximize': if (win?.isMaximized()) win.unmaximize(); else win?.maximize(); return true;
    case 'send-key': sendHelper('key|1|' + payload.strokes); sendHelper('key|0|' + payload.strokes); return true;
  }
  return publicState();
});

ipcMain.handle('app:pick-exe', async () => {
  const result = await dialog.showOpenDialog(win, {
    title: 'Select game or application executable',
    filters: [{ name: 'Executables', extensions: ['exe'] }, { name: 'All files', extensions: ['*'] }],
    properties: ['openFile']
  });
  if (result.canceled) return null;
  return { path: result.filePaths[0], name: path.basename(result.filePaths[0], '.exe') };
});
// langu