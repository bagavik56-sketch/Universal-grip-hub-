rer — Open GHub / G-Hubick shell adapted to the universal engine.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const km = window.ghub.keymap;
const KEY_NAMES = Object.keys(km.KEYS).filter(k => !/^(space|esc|numpad)/.test(k));
const NODE_LABELS = { mouse1: 'G1', mouse2: 'G2', mouse3: 'G3', mouse4: 'G4', mouse5: 'G5', g6: 'G6', g7: 'G7', g8: 'G8', g9: 'G9', wheelup: '↑', wheeldown: '↓', tiltleft: '◀', tiltright: '▶', b6: 'B6', b7: 'B7' };
// Stage coordinates for the 300x420 mouse outline. Left/right clicks flank the wheel, side buttons sit on the left wall.
const NODE_POS = {
  mouse1: [104, 70], mouse3: [150, 70], mouse2: [196, 70],
  mouse4: [78, 150], mouse5: [78, 196],
  g6: [150, 132], b6: [150, 132]
};
// Extra buttons from devices with more than seven buttons: packed into columns inside the shell.
function extraNodePos(index) {
  const extra = Math.max(0, index - 5);
  const cols = index > 17 ? 4 : index > 13 ? 3 : 2;
  const xs = cols === 2 ? [112, 188] : cols === 3 ? [92, 150, 208] : [78, 126, 174, 222];
  return [xs[extra % cols], (cols === 3 ? 220 : 230) + Math.floor(extra / cols) * (cols === 3 ? 42 : 40)];
}
const iconCache = new Map();

let state = null, screen = 'devices', deviceOpen = false, detail = 'buttons';
let pressTimer = null, lastDpiNotice = null;
let layout = 'grid', layer = 'default', selectedButton = 'mouse4', paletteTab = 'commands';
// DPI controls and manual Lua text entry are removed; scripting console remains available.

let macroDraft = [], logsHydrated = false, toastTimer = null, resizeStart = null, editingProfile = null;
let viewHistory = [];

const act = (a, p) => window.ghub.act(a, p);
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2400); }
function profile() { return state?.config.profiles.find(p => p.id === state.activeProfileId); }
function activeDevice() { return (state.devices || []).find(d => d.id === state.config.settings.activeDeviceId); }
function physicalButtons() { return activeDevice()?.buttonList || [
  { id: 'mouse1', label: 'G1', name: 'Left Click' }, { id: 'mouse2', label: 'G2', name: 'Right Click' },
  { id: 'mouse3', label: 'G3', name: 'Middle Click' }, { id: 'mouse4', label: 'G4', name: 'Side Back' },
  { id: 'mouse5', label: 'G5', name: 'Side Forward' }
]; }
function supportedDpi() { return activeDevice()?.dpi || { min: 400, max: 3200, levels: [400, 800, 1600, 3200], base: 3200 }; }
function clampDpi(v) { const s = supportedDpi(); return Math.max(s.min, Math.min(s.max, Math.round((Number(v) || s.min) / 100) * 100)); }
function dpi() { const p = profile() || {}; const s = supportedDpi(); p.dpi = p.dpi || { levels: s.levels.slice(), index: 1 }; p.dpi.levels = p.dpi.levels.map(clampDpi); return p.dpi; }
function binding(button, l = layer) { return profile()?.layers?.[l]?.[button] || { type: 'none', data: '' }; }
function buttonLabel(button) { return (km.BUTTONS.find(b => b[0] === button) || [button, button])[1]; }
function reverseScan(scan) { const f = Object.entries(km.KEYS).find(([, v]) => v.scan === scan && v.ext === 0); return f ? f[0].toUpperCase() : String(scan); }
function describe(b) {
  if (!b || b.type === 'none' || b.type === 'pass') return 'Unassigned';
  if (b.type === 'keys') return b.data.split(';').map(s => reverseScan(Number(s.split(',')[0]))).join(' + ');
  if (b.type === 'gbutton') return 'G Button: G' + (parseInt(b.data, 10) || '?');
  if (b.type === 'dpi') return 'DPI ' + String(b.data || 'up')[0].toUpperCase() + String(b.data || 'up').slice(1);
  if (b.type === 'suppress') return 'Lua trigger (original suppressed)';
  if (b.type === 'gshift') return 'G-Shift (hold)';
  if (b.type === 'sys') return 'System: ' + b.data;
  return b.type;
}
function bindingData(b) {
  if (!b || b.type === 'none') return 'Original action passes through.';
  if (b.type === 'gbutton') return 'Lua receives G_PRESSED / G_RELEASED with the mapped G-button arg.';
  if (b.type === 'dpi') return 'Changes the active DPI step when pressed.';
  if (b.type === 'keys') return 'Scan-code keystrokes; original button suppressed.';
  if (b.type === 'suppress') return 'Button reaches Lua; original OS action is suppressed.';
  if (b.type === 'gshift') return 'Hold to activate the secondary layer.';
  return 'Active assignment.';
}

/* navigation */
function currentView() { return { screen, detail, deviceOpen }; }
function pushHistory() {
  const c = currentView(), last = viewHistory[viewHistory.length - 1];
  if (!last || last.screen !== c.screen || last.detail !== c.detail || last.deviceOpen !== c.deviceOpen) viewHistory.push(c);
}
function updateBack() {
  // Always clickable: the top-left arrow returns to the Devices home from any view.
  $('#back-btn').classList.remove('hidden');
}
function syncView() {
  $$('.top-tab').forEach(b => b.classList.toggle('active', b.dataset.screen === screen));
  $$('.screen').forEach(s => s.classList.toggle('active', s.dataset.screen === screen));
  $('#devices-home').classList.toggle('hidden', deviceOpen);
  $('#device-detail').classList.toggle('hidden', !deviceOpen);
  $$('.rail-item').forEach(b => b.classList.toggle('active', b.dataset.detail === detail));
  $$('.detail-view').forEach(v => v.classList.toggle('active', v.dataset.detail === detail));
  updateBack();
}
function setScreen(name) {
  if (screen === name && !deviceOpen) return;
  pushHistory();
  screen = name; deviceOpen = false;
  syncView(); render();
}
function setDetail(name) {
  if (deviceOpen && detail === name) return;
  pushHistory();
  detail = name; deviceOpen = true; screen = 'devices';
  syncView(); render();
}
function backHome() {
  screen = 'devices'; detail = 'buttons'; deviceOpen = false;
  viewHistory = [];
  $('#settings-drawer').classList.add('hidden');
  syncView(); render();
}
$$('.top-tab').forEach(b => b.onclick = () => setScreen(b.dataset.screen));
$$('.rail-item').forEach(b => b.onclick = () => setDetail(b.dataset.detail));
$('#back-btn').onclick = backHome;
$('#min-btn').onclick = () => act('minimize');
$('#max-btn').onclick = () => act('maximize');
$('#exit-btn').onclick = () => act('exit');
$('#settings-btn').onclick = () => $('#settings-drawer').classList.remove('hidden');
$('#settings-close').onclick = () => $('#settings-drawer').classList.add('hidden');
$('#refresh-btn').onclick = () => { act('devices:refresh'); act('scan', { force: true }); toast('Rescanning devices and apps…'); };

/* state */
function applyState(next) {
  state = next;
  const out = $('#console-output');
  if (!logsHydrated) { out.textContent = (state.logs || []).join('\n'); logsHydrated = true; }
  if (next.dpiNotice && next.dpiNotice !== lastDpiNotice) {
    toast(`DPI ${next.dpiNotice}`);
    const dpiButton = Object.keys(profile()?.layers?.default || {}).find(id => profile().layers.default[id]?.type === 'dpi');
    if (dpiButton) flashButton(dpiButton);
  }
  lastDpiNotice = next.dpiNotice;
  render();
}
window.ghub.onUpdated(applyState);
window.ghub.onSwitched(({ name }) => toast('Profile switched: ' + name));
window.ghub.onLog(line => { const out = $('#console-output'); if (!line) { out.textContent = ''; return; } out.textContent += (out.textContent ? '\n' : '') + line; out.scrollTop = out.scrollHeight; });
window.ghub.onClear(() => { $('#console-output').textContent = ''; });
window.ghub.onScanDone(() => toast('Application scan complete'));
window.ghub.onDevices(d => { if (state) { state.devices = d; render(); } });
function flashButton(button) {
  const node = document.querySelector(`.node[data-button="${button}"]`);
  if (!node) return;
  clearTimeout(node._pressTimer);
  node.classList.add('pressed');
  node._pressTimer = setTimeout(() => node.classList.remove('pressed'), 320);
}
function showPress(button) {
  const info = physicalButtons().find(b => b.id === button);
  const el = $('#press-indicator');
  el.textContent = info ? `${info.label} · ${info.name}` : buttonLabel(button);
  el.classList.add('show');
  clearTimeout(pressTimer);
  pressTimer = setTimeout(() => el.classList.remove('show'), 900);
}
window.ghub.onButtonActivity(({ button, down }) => {
  flashButton(button);
  if (down) showPress(button);
});
window.ghub.onGkeyCaptured(({ button, target, layer }) => { toast(`${buttonLabel(button)} → G${target} (${layer})`); updateGbindStatus(); });
window.ghub.onCalib(button => { if (state?.config.settings.calibration) { toast('Detected: ' + buttonLabel(button)); act('calibrate', { value: false }); } });
window.ghub.ready();

function render() {
  if (!state) return;
  renderHeader();
  if (screen === 'devices') deviceOpen ? renderDetail() : renderHome();
  if (screen === 'profiles') renderProfiles();
  renderSettings();
}

/* header */
function renderHeader() {
  const sel = $('#profile-select');
  const ids = state.config.profiles.map(p => p.id).join(',');
  if (sel.dataset.ids !== ids) { sel.innerHTML = state.config.profiles.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join(''); sel.dataset.ids = ids; }
  sel.value = state.activeProfileId;
  $('#top-tabs').classList.toggle('hidden', deviceOpen);
  $('#device-heading').classList.toggle('hidden', !deviceOpen);
  updateBack();
}
$('#profile-select').onchange = e => act('set-active', { id: e.target.value });

/* devices home */
function renderHome() {
  const devices = state.devices?.length ? state.devices : [{ id: 'universal', name: 'Universal Mouse', vid: '', pid: '', buttons: 7, note: 'Generic HID mouse', profile: 'universal' }];
  $('#device-cards').classList.toggle('list', layout === 'list');
  $('#device-cards').innerHTML = devices.map(d => `<button class="device-card" data-device="${esc(d.id)}">
    <h2>${esc(d.name)}</h2><div class="status">${d.vid ? d.vid + ':' + d.pid + ' · ' : ''}${esc(d.connection || 'HID')} · ${d.buttons || 5} buttons</div>
    <svg viewBox="0 0 300 420"><path d="M150 22 C86 22 48 68 48 154 L48 268 C48 350 92 398 150 398 C208 398 252 350 252 268 L252 154 C252 68 214 22 150 22 Z" fill="#141517" stroke="#34383d" stroke-width="3"/><path d="M150 24 L150 168" stroke="#34383d" stroke-width="2"/><circle cx="150" cy="250" r="8" fill="#1196ff" opacity=".8"/></svg>
    </button>`).join('');
  $$('[data-device]').forEach(b => b.onclick = () => act('set-active-device', { id: b.dataset.device, name: devices.find(d => d.id === b.dataset.device)?.name }) .then(() => setDetail('buttons')));
}
$('#layout-grid').onclick = () => { layout = 'grid'; $('#layout-grid').classList.add('active'); $('#layout-list').classList.remove('active'); renderHome(); };
$('#layout-list').onclick = () => { layout = 'list'; $('#layout-list').classList.add('active'); $('#layout-grid').classList.remove('active'); renderHome(); };

/* device detail */
function renderDetail() {
  const activeId = state.config.settings.activeDeviceId;
  const device = (state.devices || []).find(d => d.id === activeId);
  $('#device-title').textContent = device?.name || 'Universal Mouse';
  $('#device-sub').textContent = device ? `${device.vid}:${device.pid} · Connected · HID` : 'Connected · HID';
  if (detail === 'buttons') renderAssignments();
  if (detail === 'scripting') renderScripting();
  if (detail === 'settings') renderDeviceSettings();
}

/* DPI */
function renderDpi() {
  const d = dpi(), current = d.levels[d.index - 1] || d.levels[0];
  const supported = supportedDpi();
  $('#dpi-aside').textContent = `Profile: ${profile()?.name || ''} · ${supported.min}–${supported.max}`;
  $('#art-dpi').innerHTML = `${current}<small>CURRENT DPI</small>`;
  $('#dpi-strip').innerHTML = d.levels.map((v, i) => `<button data-i="${i}" class="${i + 1 === d.index ? 'active' : ''}">${v}</button>`).join('');
  $$('#dpi-strip button').forEach(b => b.onclick = () => act('dpi:set-index', { index: Number(b.dataset.i) + 1 }));
  $('#dpi-rows').innerHTML = d.levels.map((v, i) => `<div class="dpi-row ${i + 1 === d.index ? 'active' : ''}" data-i="${i}">
    <div class="dpi-slot"><span class="dpi-bar"></span><span>${i + 1}</span>${i === 0 ? '<i class="default-dot" title="default"></i>' : ''}</div>
    <input type="range" min="${supported.min}" max="${supported.max}" step="100" value="${v}" data-range="${i}">
    <input type="number" value="${v}" data-num="${i}">
  </div>`).join('');
  $$('[data-range]').forEach(el => el.oninput = () => { const next = dpi().levels.slice(); next[Number(el.dataset.range)] = Number(el.value); act('dpi:set-levels', { levels: next }); });
  $$('[data-num]').forEach(el => el.onchange = () => { const next = dpi().levels.slice(); next[Number(el.dataset.num)] = Number(el.value); act('dpi:set-levels', { levels: next }); });
  $('#report-rate').value = String(state.config.settings.reportRateHz || 1000);
}
$('#dpi-add').onclick = () => { const d = dpi(), s = supportedDpi(); act('dpi:set-levels', { levels: [...d.levels, clampDpi(Math.min(s.max, (d.levels[d.levels.length - 1] || s.base) * 2))] }); };
$('#dpi-delete').onclick = () => { const d = dpi(); if (d.levels.length > 1) act('dpi:set-levels', { levels: d.levels.slice(0, -1) }); };
$('#report-rate').onchange = e => act('set-setting', { key: 'reportRateHz', value: Number(e.target.value) });

/* assignments */
const PALETTE = {
  commands: [{ icon: 'flash', name: 'Map as G Button', sub: 'Lua G1–G18', gbutton: true }, { icon: 'flash', name: 'G-Shift', sub: 'Hold layer', type: 'gshift', data: '' }, { icon: 'flash', name: 'Profile cycle', sub: 'Next profile', type: 'profile', data: 'next' }, { icon: 'flash', name: 'Clear', sub: 'Unassign', type: 'none', data: '' }],
  keys: [{ icon: 'keyboard', name: 'Shortcut', sub: 'Modifier + key', builder: true }, ...['a','c','v','x','f','spacebar','enter','escape','tab','f1','f5','f13','f24'].map(k => ({ icon: 'keyboard', name: k.toUpperCase(), sub: 'Single key', type: 'keys', data: keyStroke(k) }))],
  actions: [{ icon: 'flash', name: 'Play / Pause', sub: 'Media', type: 'sys', data: 'playpause' }, { icon: 'flash', name: 'Next Track', sub: 'Media', type: 'sys', data: 'nexttrack' }, { icon: 'flash', name: 'Previous Track', sub: 'Media', type: 'sys', data: 'prevtrack' }, { icon: 'flash', name: 'Volume Up', sub: 'System', type: 'sys', data: 'volumeup' }, { icon: 'flash', name: 'Volume Down', sub: 'System', type: 'sys', data: 'volumedown' }, { icon: 'flash', name: 'Mute', sub: 'System', type: 'sys', data: 'mute' }],
  system: [{ icon: 'flash', name: 'Launch app', sub: 'Choose .exe', launch: true }, { icon: 'flash', name: 'Cycle profile', sub: 'Profile control', type: 'profile', data: 'next' }, { icon: 'flash', name: 'G-Shift hold', sub: 'Layer modifier', type: 'gshift', data: '' }]
};
function keyStroke(k) { const key = km.KEYS[k]; return key ? `${key.scan},${key.ext}` : ''; }
function encodeMacro(m) { return (m.steps || []).map(s => s.type === 'delay' ? 'S' + s.ms : ((km.KEYS[s.key]) ? ((s.action === 'up' ? 'U' : 'D') + km.KEYS[s.key].scan + ',' + km.KEYS[s.key].ext) : '')).filter(Boolean).join(';'); }
function renderNodes() {
  const physical = physicalButtons();
  const stage = $('#mouse-nodes');
  const ids = physical.map(b => b.id).join(',');
  if (stage.dataset.ids !== ids) {
    stage.innerHTML = physical.map(b => `<button class="node" data-button="${esc(b.id)}" title="${esc(b.name)}">${esc(b.label)}</button>`).join('');
    stage.dataset.ids = ids;
    $$('.node', stage).forEach(n => n.onclick = () => { selectedButton = n.dataset.button; renderAssignments(); });
    physical.forEach((b, i) => {
      const n = stage.querySelector(`.node[data-button="${b.id}"]`);
      const [x, y] = NODE_POS[b.id] || extraNodePos(i);
      n.style.left = (x / 300 * 100).toFixed(3) + '%';
      n.style.top = (y / 420 * 100).toFixed(3) + '%';
    });
  }
  return physical;
}
function renderAssignments() {
  const p = profile();
  $('#assignment-subtitle').textContent = `${p?.name || ''} · ${layer === 'gshift' ? 'G-Shift' : 'Default'}`;
  $$('.layer-btn').forEach(b => b.classList.toggle('active', b.dataset.layer === layer));
  const physical = renderNodes();
  const allowed = new Set(physical.map(b => b.id));
  if (!allowed.has(selectedButton) && physical.length) selectedButton = physical[0].id;
  $$('.node').forEach(n => {
    const b = binding(n.dataset.button);
    n.classList.toggle('selected', n.dataset.button === selectedButton);
    n.classList.toggle('bound', b.type !== 'none' && b.type !== 'pass');
  });
  $('#shortcut-key').innerHTML = KEY_NAMES.map(k => `<option value="${esc(k)}">${k.toUpperCase()}</option>`).join('');
  if (!$('#macro-key').options.length) $('#macro-key').innerHTML = KEY_NAMES.map(k => `<option value="${esc(k)}">${k.toUpperCase()}</option>`).join('');
  renderPalette(); renderDetails();
  const gshiftOptions = (km.BUTTONS || []).filter(b => b[0] !== 'mouse1' && b[0] !== 'mouse2');
  const sel = $('#gshift-select'), ids = gshiftOptions.map(b => b[0]).join(',');
  if (sel.dataset.ids !== ids) { sel.innerHTML = '<option value="">None</option>' + gshiftOptions.map(b => `<option value="${b[0]}">${esc(b[1])}</option>`).join(''); sel.dataset.ids = ids; }
  const gshift = ['mouse1', 'mouse2'].includes(p?.gshiftButton) ? '' : (p?.gshiftButton || '');
  sel.value = gshift;
  const gids = (km.G_BUTTONS || []).map(g => g.id).join(',');
  for (const id of ['#gbutton-target', '#gbind-target']) {
    const el = $(id);
    if (el.dataset.ids !== gids) { el.innerHTML = km.G_BUTTONS.map(g => `<option value="${g.id}">${esc(g.label + ' — ' + g.hint)}</option>`).join(''); el.dataset.ids = gids; }
    if (!el.value) el.value = id === '#gbutton-target' ? '4' : '1';
  }
  updateGbindStatus();
}
function renderPalette() {
  const q = ($('#palette-search').value || '').toLowerCase();
  $$('.p-tab').forEach(t => t.classList.toggle('active', t.dataset.tab === paletteTab));
  let items = paletteTab === 'macros' ? (profile()?.macros || []).map(m => ({ icon: 'flash', name: m.name, sub: m.mode || 'once', type: 'macro', data: (m.mode || 'once') + '|' + encodeMacro(m) })) : (PALETTE[paletteTab] || []);
  items = items.filter(i => (i.name + ' ' + (i.sub || '')).toLowerCase().includes(q));
  $('#palette-items').innerHTML = items.map((i, idx) => `<button class="palette-item" data-idx="${idx}"><span class="icon icon-${esc(i.icon || 'flash')}"></span><span><strong>${esc(i.name)}</strong><small>${esc(i.sub || '')}</small></span></button>`).join('');
  $$('.palette-item').forEach(el => el.onclick = () => choosePaletteItem(items[Number(el.dataset.idx)]));
  $('#shortcut-builder').classList.toggle('hidden', paletteTab !== 'keys');
  $('#macro-builder').classList.toggle('hidden', paletteTab !== 'macros');
}
function choosePaletteItem(item) {
  if (item.builder) { $('#shortcut-builder').scrollIntoView({ behavior: 'smooth' }); return; }
  if (item.gbutton) { $('#map-gbutton').click(); return; }
  if (item.launch) return;
  if (!item.type) return;
  act('set-binding', { layer, button: selectedButton, binding: { type: item.type, data: item.data || '' } });
  toast(`${item.name} → ${buttonLabel(selectedButton)}`);
}
function renderDetails() {
  const b = binding(selectedButton);
  const info = physicalButtons().find(x => x.id === selectedButton);
  $('#detail-title').textContent = info ? `${info.label} / ${info.name}` : buttonLabel(selectedButton);
  $('#detail-button').textContent = `${selectedButton} · ${layer}`;
  $('#detail-binding').textContent = describe(b);
  $('#detail-data').textContent = bindingData(b);
}
function updateGbindStatus() {
  const l = state?.gkeyListening;
  $('#gbind-status').textContent = l ? `Listening on ${l.layer} → G${l.target}. Click any mouse button.` : 'Select a G key, press Listen, then click any mouse button.';
  $('#gbind-start').textContent = l ? 'Cancel' : 'Listen';
}
$$('.layer-btn').forEach(b => b.onclick = () => { layer = b.dataset.layer; renderAssignments(); });
// Node clicks are attached by renderNodes() because the button set is rebuilt per device.
$$('.p-tab').forEach(t => t.onclick = () => { paletteTab = t.dataset.tab; renderPalette(); });
$('#palette-search').oninput = renderPalette;
$('#gshift-select').onchange = e => act('set-gshift', { button: e.target.value });
$('#clear-binding').onclick = () => act('set-binding', { layer, button: selectedButton, binding: { type: 'none', data: '' } });
$('#map-gbutton').onclick = () => { const t = $('#gbutton-target').value; act('set-binding', { layer, button: selectedButton, binding: { type: 'gbutton', data: t } }); toast(`${buttonLabel(selectedButton)} → G${t}`); };
$('#gbind-start').onclick = () => { const l = state?.gkeyListening; act('gkey:listen', l ? { cancel: true } : { target: $('#gbind-target').value, layer }); toast(l ? 'G-key bind cancelled' : `Listening → G${$('#gbind-target').value}`); };
$('#calibrate-btn').onclick = () => act('calibrate', { value: !state.config.settings.calibration });
$('#apply-shortcut').onclick = () => {
  const strokes = [...$$('[data-mod]:checked').map(m => m.dataset.mod), $('#shortcut-key').value].map(keyStroke).filter(Boolean).join(';');
  act('set-binding', { layer, button: selectedButton, binding: { type: 'keys', data: strokes } });
};
$('#macro-add-step').onclick = () => {
  const ms = Number($('#macro-delay').value) || 0;
  if (ms > 0) macroDraft.push({ type: 'delay', ms });
  macroDraft.push({ type: 'key', key: $('#macro-key').value, action: $('#macro-action').value });
  $('#macro-steps').innerHTML = macroDraft.map((s, i) => `<li>${esc(s.type === 'delay' ? 'wait ' + s.ms + 'ms' : s.action + ' ' + s.key)} <button data-i="${i}">×</button></li>`).join('');
  $$('#macro-steps button').forEach(b => b.onclick = () => { macroDraft.splice(Number(b.dataset.i), 1); $('#macro-add-step').click(); });
};
$('#macro-save').onclick = () => {
  const name = $('#macro-name').value.trim();
  if (!name || !macroDraft.length) return toast('Name and steps required');
  act('save-macro', { macro: { id: 'm_' + Date.now().toString(36), name, mode: $('#macro-mode').value, steps: macroDraft.slice() } });
  macroDraft = []; $('#macro-name').value = ''; $('#macro-steps').innerHTML = ''; toast('Macro saved');
};

/* scripting */
const editor = $('#lua-editor');
function currentScript() { return profile()?.scripts?.find(s => s.id === profile()?.activeScriptId); }
function renderScripting() {
  const p = profile(), scripts = p?.scripts || [], sel = $('#script-select');
  if (sel.dataset.ids !== scripts.map(s => s.id).join(',')) { sel.innerHTML = scripts.map(s => `<option value="${esc(s.id)}">${esc(s.name)}</option>`).join('') || '<option value="">No scripts</option>'; sel.dataset.ids = scripts.map(s => s.id).join(','); }
  const s = currentScript(); sel.value = s?.id || ''; $('#script-name').textContent = s?.name || '(no script)';
  if (document.activeElement !== editor) { editor.value = s?.content || ''; updateHighlight(); }
}
function saveScript() { const s = currentScript(); act('save-script', { profileId: profile().id, scriptId: s?.id || 's_' + Date.now().toString(36), name: s?.name || 'script.lua', content: editor.value }); toast('Script saved and running'); }
$('#script-select').onchange = e => act('select-script', { id: e.target.value });
$('#script-new').onclick = () => act('create-script', {});
$('#script-save').onclick = saveScript;
$('#script-import').onclick = () => $('#lua-file').click();
$('#script-export').onclick = () => { const s = currentScript(); if (!s) return; const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s.content], { type: 'text/plain' })); a.download = s.name || 'script.lua'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
$('#lua-file').onchange = async e => { const f = e.target.files[0]; if (!f) return; await act('save-script', { profileId: profile().id, scriptId: 's_' + Date.now().toString(36), name: f.name, content: await f.text() }); toast('Imported ' + f.name); e.target.value = ''; };
document.addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && detail === 'scripting' && deviceOpen) { e.preventDefault(); saveScript(); } });
editor.addEventListener('input', updateHighlight);
editor.addEventListener('scroll', () => { $('#lua-highlight').scrollTop = editor.scrollTop; $('#lua-highlight').scrollLeft = editor.scrollLeft; });
function updateHighlight() {
  const src = esc(editor.value).replace(/&quot;/g, '"');
  const re = /(--[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b(?:function|local|if|then|else|elseif|end|while|for|do|return|and|or|not|nil|true|false|repeat|until|break)\b|\b\d+(?:\.\d+)?\b|\b[A-Za-z_]\w*(?=\s*\())/g;
  $('#lua-highlight').innerHTML = src.replace(re, m => { let c = 'tok-fn'; if (m.startsWith('--')) c = 'tok-comment'; else if (m[0] === '"' || m[0] === "'") c = 'toks'; else if (/^\d/.test(m)) c = 'tok-num'; else if (/^(function|local|if|then|else|elseif|end|while|for|do|return|and|or|not|nil|true|false|repeat|until|break)$/.test(m)) c = 'tok-key'; return `<span class="${c}">${m}</span>`; }) + '\n';
  $('#line-numbers').textContent = Array.from({ length: editor.value.split('\n').length }, (_, i) => i + 1).join('\n');
}
$('#console-clear').onclick = () => act('clear-log');
$('#console-resizer').onmousedown = e => { resizeStart = { y: e.clientY, h: $('#console').offsetHeight }; };
document.addEventListener('mousemove', e => { if (resizeStart) $('#console').style.height = Math.max(90, Math.min(460, resizeStart.h - (e.clientY - resizeStart.y))) + 'px'; });
document.addEventListener('mouseup', () => { resizeStart = null; });

/* profiles */
function renderProfiles() {
  const profiles = [...state.config.profiles].sort((a, b) => a.id === 'desktop' ? -1 : b.id === 'desktop' ? 1 : a.name.localeCompare(b.name));
  $('#profile-switching').checked = !state.config.settings.persistentProfile;
  $('#import-ghub').textContent = 'Import from G HUB';
  $('#game-grid').innerHTML = profiles.map(p => {
    const d = p.dpi || { levels: [400, 800, 1600, 3200, 6400, 12800], index: 1 };
    const exe = p.apps?.[0]?.exe;
    return `<div class="profile-card ${p.id === state.activeProfileId ? 'active' : ''}" data-profile="${p.id}">
      <h3>${p.id === 'desktop' ? '▣ ' : ''}${esc(p.name)}</h3>
      <div class="exe" title="${esc(exe || '')}">${p.id === 'desktop' ? 'Default when no app matches' : esc(exe || 'No app linked · manual only')}</div>
      <div class="chips">${d.levels.map((v, i) => `<span class="chip ${i + 1 === d.index ? 'active' : ''} ${i === 0 ? 'default' : ''}">${v}</span>`).join('')}<span class="chip rate">${state.config.settings.reportRateHz || 1000} Hz</span></div>
      <div class="card-actions"><button class="btn ${p.id === state.activeProfileId ? 'secondary' : 'primary'}" data-activate="${p.id}">${p.id === state.activeProfileId ? 'Re-apply' : 'Activate'}</button><button class="btn ghost" data-edit="${p.id}">Edit</button>${p.id !== 'desktop' ? `<button class="btn ghost" data-delete="${p.id}">Delete</button>` : ''}</div>
    </div>`;
  }).join('');
  $('#game-count').textContent = `${profiles.length} profiles · ${(state.apps || []).length} discovered apps`;
  $$('[data-activate]').forEach(b => b.onclick = () => act('set-active', { id: b.dataset.activate }));
  $$('[data-edit]').forEach(b => b.onclick = () => openEditor(b.dataset.edit));
  $$('[data-delete]').forEach(b => b.onclick = () => act('delete-profile', { id: b.dataset.delete }));
}
function openEditor(id) {
  const p = state.config.profiles.find(x => x.id === id); if (!p) return;
  editingProfile = p;
  $('#editor-name').value = p.name;
  $('#editor-exe').value = p.apps?.[0]?.exe || '';
  $('#editor-script').value = p.scripts?.find(s => s.id === p.activeScriptId)?.content || '';
  $('#editor-delete').classList.toggle('hidden', p.id === 'desktop');
  $('#profile-editor').classList.remove('hidden');
}
$('#add-game-btn').onclick = async () => { const picked = await window.ghub.pickExe(); if (picked) { await act('add-profile', { name: picked.name, exe: picked.path }); toast('Profile created: ' + picked.name); } };
$('#import-ghub').onclick = () => act('scan', { force: true });
$('#editor-close').onclick = () => $('#profile-editor').classList.add('hidden');
$('#editor-delete').onclick = () => { if (editingProfile) act('delete-profile', { id: editingProfile.id }); $('#profile-editor').classList.add('hidden'); };
$('#editor-save').onclick = async () => {
  if (!editingProfile) return;
  await act('update-profile', { patch: { name: $('#editor-name').value } });
  const s = editingProfile.scripts?.find(x => x.id === editingProfile.activeScriptId);
  await act('save-script', { profileId: editingProfile.id, scriptId: s?.id || 's_' + Date.now().toString(36), name: s?.name || 'script.lua', content: $('#editor-script').value });
  $('#profile-editor').classList.add('hidden'); toast('Profile saved');
};
$('#profile-switching').onchange = e => act('set-setting', { key: 'persistentProfile', value: !e.target.checked });

/* device settings + app settings */
function renderDeviceSettings() {
  $('#device-filter').checked = !!state.config.settings.deviceFilter;
  $('#g-emulation').checked = !!state.config.settings.gEmulation;
  const devices = state.devices || [], activeId = state.config.settings.activeDeviceId;
  const dev = activeDevice() || { name: 'Universal Mouse', vid: '', pid: '', buttons: 5, rgb: false, dpi: supportedDpi() };
  $('#hardware-info').innerHTML = `<h4>${esc(dev.name)}</h4><div class="meta">${dev.vid ? dev.vid + ':' + dev.pid + ' · ' : ''}${dev.buttons} buttons · DPI ${dev.dpi.min}–${dev.dpi.max} · RGB ${dev.rgb ? 'supported' : 'not supported'}</div><div class="button-map">${physicalButtons().map(b => `<span>${esc(b.label)} · ${esc(b.name)}</span><span>${esc(describe(binding(b.id, 'default')))}${binding(b.id, 'gshift').type !== 'none' ? ' / G⇧: ' + esc(describe(binding(b.id, 'gshift'))) : ''}</span>`).join('')}</div>`;
  $('#rgb-section').classList.toggle('hidden', !dev.rgb);
  if (dev.rgb) {
    const rgb = profile()?.rgb || { enabled: false, color: '#00B8FC', mode: 'static' };
    $('#rgb-mode').value = rgb.mode || 'static';
    $('#rgb-color').value = rgb.color || '#00B8FC';
  }
  $('#device-list').innerHTML = devices.length ? devices.map(d => `<div class="device-row ${d.id === activeId ? 'active' : ''}"><span class="icon icon-mouse"></span><div><strong>${esc(d.name)}</strong><small>${esc(d.vid)}:${esc(d.pid)} · ${d.buttons} buttons</small></div></div>`).join('') : '<div class="muted small">No device detected</div>';
  const sel = $('#device-select'), ids = devices.map(d => d.id).join(',');
  if (sel.dataset.ids !== ids) { sel.innerHTML = '<option value="">Universal HID</option>' + devices.map(d => `<option value="${esc(d.id)}">${esc(d.name)} — ${esc(d.vid)}:${esc(d.pid)}</option>`).join(''); sel.dataset.ids = ids; }
  sel.value = activeId || '';
  $('#device-buttons').value = dev.buttons;
  $('#last-input').textContent = state.lastInputDevice ? `Last input: ${state.lastInputDevice.vid}:${state.lastInputDevice.pid}` : 'Last input: waiting for hardware event';
}
$('#rgb-apply').onclick = () => {
  const rgb = { enabled: $('#rgb-mode').value !== 'off', color: $('#rgb-color').value, mode: $('#rgb-mode').value };
  act('update-profile', { patch: { rgb } });
  document.documentElement.style.setProperty('--primary', rgb.enabled ? rgb.color : '#1196ff');
  toast(rgb.enabled ? 'RGB profile saved' : 'RGB off');
};
$('#device-filter').onchange = e => act('set-setting', { key: 'deviceFilter', value: e.target.checked });
$('#g-emulation').onchange = e => act('set-setting', { key: 'gEmulation', value: e.target.checked });
$('#device-select').onchange = e => act('set-active-device', { id: e.target.value || null });
$('#device-buttons').onchange = e => {
  const count = Math.max(3, Math.min(32, Number(e.target.value) || 5));
  act('set-device-buttons', { id: activeDevice()?.id, count }).then(() => toast(`Physical buttons set to ${count}`));
};
$('#refresh-devices').onclick = () => { act('devices:refresh'); toast('Scanning HID devices…'); };
function renderSettings() {
  const s = state.config.settings;
  $('#set-login').checked = !!s.startOnLogin; $('#set-tray').checked = !!s.minimizeToTray; $('#set-persistent').checked = !!s.persistentProfile;
  const sel = $('#set-persistent-profile'), ids = state.config.profiles.map(p => p.id).join(',');
  if (sel.dataset.ids !== ids) { sel.innerHTML = state.config.profiles.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join(''); sel.dataset.ids = ids; }
  sel.value = s.persistentProfileId || state.activeProfileId;
  $('#settings-helper').textContent = 'HID bridge: ' + (state.helperReady ? 'online' : 'offline');
}
$('#set-login').onchange = e => act('set-setting', { key: 'startOnLogin', value: e.target.checked });
$('#set-tray').onchange = e => act('set-setting', { key: 'minimizeToTray', value: e.target.checked });
$('#set-persistent').onchange = e => act('set-setting', { key: 'persistentProfile', value: e.target.checked });
$('#set-persistent-profile').onchange = e => act('set-setting', { key: 'persistentProfileId', value: e.target.value });
OTTO  �