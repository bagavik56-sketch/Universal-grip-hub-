ri-backed G HUB Lua 5.1-compatible runtime with cancellable Sleep and profile scoping.
const { lua, lauxlib, lualib, to_luastring, to_jsstring } = require('fengari');
const { resolveKey } = require('./keymap');

const S = to_luastring;

function jstring(L, i) {
  const p = lua.lua_tostring(L, i);
  return p == null ? '' : to_jsstring(p);
}
function pushStr(L, v) { lua.lua_pushstring(L, S(String(v))); return 1; }
const LOCK_VK = { scrolllock: 0x91, capslock: 0x14, numlock: 0x90 };
function pushBool(L, v) { lua.lua_pushboolean(L, v ? 1 : 0); return 1; }
function pushInt(L, v) { lua.lua_pushinteger(L, v | 0); return 1; }

class LuaEngine {
  constructor(host) {
    this.host = host;
    this.L = null;
    this.profile = null;
    this.aborted = false;
    this.deadline = 0;
    this.waiters = new Set();
    this.coroutines = new Set();
    this.eventQueue = [];
    this.eventBusy = false;
    this.locks = { scrolllock: false, capslock: false, numlock: false };
    this.primaryEvents = false;
    this.mkeys = { 1: 1, 2: 1, 3: 1 };
    this.started = Date.now();
    this.scriptName = '';
  }

  load(profile) {
    this.abort();
    this.aborted = false;
    this.deadline = 0;
    this.eventQueue = [];
    this.eventBusy = false;
    this.profile = profile;
    this.primaryEvents = false;
    this.locks = { scrolllock: false, capslock: false, numlock: false };
    this.mkeys = { 1: 1, 2: 1, 3: 1 };
    const script = (profile.scripts || []).find(s => s.id === profile.activeScriptId) || (profile.scripts || [])[0];
    this.scriptName = script ? script.name : '(no script)';
    if (!script || !script.content || !script.content.trim()) {
      this.host.log('[lua] no active script for ' + profile.name);
      return;
    }
    const L = lauxlib.luaL_newstate();
    lualib.luaL_openlibs(L);
    this.L = L;
    this.register(L);
    const ok = this.runChunk(L, script.content, script.name);
    if (!ok) return;
    this.host.log('[lua] loaded ' + script.name + ' -> ' + profile.name);
    this.dispatch('PROFILE_ACTIVATED', profile.name, 'profile');
  }

  register(L) {
    const fn = (name, impl) => {
      lua.lua_pushcfunction(L, (state) => {
        try { return impl(state, lua.lua_gettop(state)); }
        catch (e) {
          // Fengari signals yield/error through a jump object; the VM must unwind it.
          if (e && typeof e === 'object' && typeof e.status === 'number') throw e;
          this.host.log('[lua error] ' + name + ': ' + (e && e.message ? e.message : String(e)));
          pushStr(state, '');
          return 1;
        }
      });
      lua.lua_setglobal(L, S(name));
    };

    fn('__host', (st, n) => {
      const cmd = jstring(st, 1);
      const a = (i) => n >= i ? jstring(st, i) : '';
      switch (cmd) {
        case 'clear': this.host.clearLog(); return 0;
        case 'running': return pushInt(st, Date.now() - this.started);
        case 'date': {
          const fmt = n >= 2 ? jstring(st, 2) : '%Y-%m-%d %H:%M:%S';
          const t = n >= 3 ? Number(jstring(st, 3)) : NaN;
          return pushStr(st, formatDate(fmt, Number.isFinite(t) ? new Date(t * 1000) : new Date()));
        }
        case 'getstate': {
          const state = this.host.inputState;
          return pushStr(st, JSON.stringify(state));
        }
        case 'getmkey': return pushInt(st, this.mkeys[a(2) || '1'] || 1);
        case 'setmkey': this.mkeys[a(2) || '1'] = parseInt(a(3) || '1', 10); return 0;
        case 'macro': this.host.macro(a(2), 'play'); return 0;
        case 'macroplay': this.host.macro(a(2), 'play'); return 0;
        case 'macropress': this.host.macro(a(2), 'press'); return 0;
        case 'macrorelease': this.host.macro(a(2), 'release'); return 0;
        case 'macroabort': this.host.macro('', 'abort'); return 0;
        case 'profilecycle': this.host.cycleProfile(); return 0;
        case 'enableprimary': this.primaryEvents = a(2) === '1'; return 0;
        default: return 0;
      }
    });

    fn('Sleep', (st) => {
      const ms = Math.max(0, parseInt(jstring(st, 1), 10) || 0);
      lua.lua_pushinteger(st, ms);
      return lua.lua_yield(st, 1);
    });

    fn('EnablePrimaryMouseButtonEvents', (st, n) => {
      this.primaryEvents = n > 0 && lua.lua_toboolean(st, 1) !== 0; return 0;
    });

    fn('PressMouseButton', (st, n) => { this.mouseCommand(st, n, '1'); return 0; });
    fn('ReleaseMouseButton', (st, n) => { this.mouseCommand(st, n, '0'); return 0; });
    fn('PressAndReleaseMouseButton', (st, n) => { this.mouseCommand(st, n, '1'); this.mouseCommand(st, n, '0'); return 0; });
    fn('IsMouseButtonPressed', (st, n) => {
      // G HUB: 1 left, 2 middle, 3 right, 4 X1, 5 X2.
      const b = parseInt(jstring(st, 1), 10);
      const mask = this.host.inputState.buttons || 0;
      const physicalIndex = { 1: 0, 2: 2, 3: 1, 4: 3, 5: 4 }[b];
      const pressed = physicalIndex != null ? !!(mask & (1 << physicalIndex)) : this.host.inputState.extraButtons?.[b] === true;
      return pushBool(st, pressed);
    });
    fn('MoveMouseRelative', (st, n) => {
      const x = parseInt(jstring(st, 1), 10) || 0, y = parseInt(jstring(st, 2), 10) || 0;
      this.host.send('move|' + x + '|' + y); return 0;
    });
    fn('MoveMouseTo', (st, n) => {
      const x = clamp65535(parseInt(jstring(st, 1), 10) || 0), y = clamp65535(parseInt(jstring(st, 2), 10) || 0);
      this.host.send('moveabs|' + x + '|' + y); return 0;
    });
    fn('MoveMouseToVirtual', (st, n) => {
      const x = clamp65535(parseInt(jstring(st, 1), 10) || 0), y = clamp65535(parseInt(jstring(st, 2), 10) || 0);
      if (this.host.moveMouseVirtual) this.host.moveMouseVirtual(x, y);
      else this.host.send('moveabs|' + x + '|' + y);
      return 0;
    });
    fn('MoveMouseWheel', (st, n) => { this.host.send('wheel|' + (parseInt(jstring(st, 1), 10) || 0)); return 0; });
    fn('GetMousePosition', (st) => {
      const p = this.host.inputState;
      lua.lua_pushinteger(st, p.x || 0); lua.lua_pushinteger(st, p.y || 0); return 2;
    });

    fn('PressKey', (st, n) => this.keyCommand(st, n, '1'));
    fn('ReleaseKey', (st, n) => this.keyCommand(st, n, '0'));
    fn('PressAndReleaseKey', (st, n) => {
      this.toggleLocks(st, n);
      this.keyCommand(st, n, '1'); this.keyCommand(st, n, '0'); return 0;
    });
    fn('IsModifierPressed', (st, n) => pushBool(st, isModifier(jstring(st, 1), this.host.inputState.mods || '')));
    fn('IsKeyLockOn', (st, n) => {
      const name = jstring(st, 1).toLowerCase();
      if (name in this.locks) return pushBool(st, this.locks[name]);
      return pushBool(st, isLock(name, this.host.inputState.mods || ''));
    });

    fn('GetRunningTime', (st) => pushInt(st, Date.now() - this.started));
    fn('GetDate', (st, n) => {
      const fmt = n >= 1 ? jstring(st, 1) : '%Y-%m-%d %H:%M:%S';
      const t = n >= 2 ? Number(jstring(st, 2)) : NaN;
      return pushStr(st, formatDate(fmt, Number.isFinite(t) ? new Date(t * 1000) : new Date()));
    });
    fn('OutputLogMessage', (st, n) => {
      const fmt = jstring(st, 1);
      let msg = fmt;
      if (n > 1) {
        lua.lua_getglobal(st, S('string')); lua.lua_getfield(st, -1, S('format'));
        lua.lua_remove(st, -2);
        for (let i = 1; i <= n; i++) lua.lua_pushvalue(st, i);
        if (lua.lua_pcall(st, n, 1, 0) === 0) msg = jstring(st, -1);
        lua.lua_pop(st, 1);
      }
      this.host.log(msg.replace(/\n$/, ''));
      return 0;
    });
    fn('ClearLog', () => { this.host.clearLog(); return 0; });
    fn('PlayMacro', (st, n) => { this.host.macro(jstring(st, 1), 'play'); return 0; });
    fn('PressMacro', (st, n) => { this.host.macro(jstring(st, 1), 'press'); return 0; });
    fn('ReleaseMacro', (st, n) => { this.host.macro(jstring(st, 1), 'release'); return 0; });
    fn('AbortMacro', () => { this.host.macro('', 'abort'); return 0; });
    fn('SetMKeyState', (st, n) => { this.mkeys[jstring(st, 1)] = parseInt(jstring(st, 2) || '1', 10); return 0; });
    fn('GetMKeyState', (st) => pushInt(st, this.mkeys[jstring(st, 1) || '1'] || 1));

    fn('SetMouseDPITable', (st, n) => {
      const levels = [];
      const len = Math.min(16, lua.lua_rawlen(st, 1) || 0);
      for (let i = 1; i <= len; i++) {
        lua.lua_rawgeti(st, 1, i);
        levels.push(Math.round(lua.lua_tonumber(st, -1) || 400));
        lua.lua_pop(st, 1);
      }
      const index = n >= 2 ? parseInt(jstring(st, 2), 10) : 1;
      this.host.setDpiTable?.(levels, index);
      return 0;
    });
    fn('SetMouseDPITableIndex', (st, n) => { this.host.setDpiIndex?.(parseInt(jstring(st, 1), 10) || 1); return 0; });
    fn('GetMouseDPI', (st) => {
      const d = this.host.getDpi?.();
      return pushInt(st, d ? (d.levels[d.index - 1] || d.levels[0]) : 0);
    });

  }

  mouseCommand(st, n, down) {
    // G HUB numbering -> helper physical index (1 left, 2 right, 3 middle).
    const btn = parseInt(jstring(st, 1), 10) || 1;
    const physical = { 1: 1, 2: 3, 3: 2, 4: 4, 5: 5 }[btn] || btn;
    this.host.send('mouse|' + physical + '|' + down + '|0');
    return 0;
  }

  toggleLocks(st, n) {
    for (let i = 1; i <= n; i++) {
      const name = jstring(st, i).toLowerCase();
      if (name in this.locks) this.locks[name] = !this.locks[name];
    }
  }

  keyCommand(st, n, down) {
    const strokes = [];
    for (let i = 1; i <= n; i++) {
      const raw = jstring(st, i);
      if (LOCK_VK[raw.toLowerCase()]) {
        this.host.send('keyvk|' + down + '|' + LOCK_VK[raw.toLowerCase()]);
        continue;
      }
      const key = resolveKey(/^\d+$/.test(raw) ? parseInt(raw, 10) : raw);
      if (key) strokes.push(key.scan + ',' + key.ext);
    }
    if (strokes.length) this.host.send('key|' + down + '|' + strokes.join(';'));
    return 0;
  }

  runChunk(L, code, name) {
    const co = lua.lua_newthread(L);
    this.coroutines.add(co);
    const st = lauxlib.luaL_loadstring(co, S('-- ' + String(name).replace(/[\r\n]/g, ' ') + '\n' + code));
    if (st !== 0) { this.reportError(co, 'load'); this.coroutines.delete(co); lua.lua_pop(L, 1); return false; }
    this.pump(co, lua.lua_resume(co, null, 0), 'load').then(() => {
      this.coroutines.delete(co);
      if (L === this.L) lua.lua_pop(L, 1);
    });
    return true;
  }

  dispatch(event, arg, family, options = {}) {
    if (!this.L || this.aborted) return;
    this.eventQueue.push({ event, arg, family, options });
    if (!this.eventBusy) this.drainEvents();
  }

  async drainEvents() {
    if (this.eventBusy) return;
    this.eventBusy = true;
    while (this.eventQueue.length && !this.aborted && this.L) {
      const item = this.eventQueue.shift();
      try { await this.dispatchNow(item); }
      catch (e) { this.host.log('[lua error] event ' + item.event + ': ' + (e?.message || String(e))); }
    }
    this.eventBusy = false;
  }

  async dispatchNow({ event, arg, family, options }) {
    if (!this.L || this.aborted) return;
    if (!options.allowPrimary && !this.primaryEvents && Number(arg) === 1 && /^(MOUSE_BUTTON_|G_|M_)/.test(event)) return;
    const owner = this.L;
    const co = lua.lua_newthread(owner);
    this.coroutines.add(co);
    lua.lua_getglobal(co, S('OnEvent'));
    if (lua.lua_type(co, -1) !== lua.LUA_TFUNCTION) { lua.lua_pop(co, 1); this.coroutines.delete(co); lua.lua_pop(owner, 1); return; }
    lua.lua_pushstring(co, S(event));
    if (typeof arg === 'number') lua.lua_pushinteger(co, arg); else lua.lua_pushstring(co, S(String(arg ?? '')));
    lua.lua_pushstring(co, S(family || 'mouse'));
    const status = lua.lua_resume(co, null, 3);
    await this.pump(co, status, event);
    this.coroutines.delete(co);
    if (owner === this.L) lua.lua_pop(owner, 1);
  }

  async pump(co, status, tag) {
    let guard = 0;
    while (status === lua.LUA_YIELD && !this.aborted && guard++ < 100000) {
      const requested = Math.max(0, lua.lua_tointeger(co, -1) || 0);
      lua.lua_pop(co, 1);
      const waited = await this.wait(requested);
      if (waited == null || this.aborted) return;
      if (this.deadline && Date.now() > this.deadline) { this.reportError(co, tag + ': profile switch deadline'); return; }
      lua.lua_pushinteger(co, waited);
      status = lua.lua_resume(co, null, 1);
    }
    if (!this.aborted && status !== lua.LUA_OK) this.reportError(co, tag);
  }

  wait(ms) {
    return new Promise(resolve => {
      const started = Date.now();
      const timer = setTimeout(() => { this.waiters.delete(entry); resolve(Date.now() - started); }, ms);
      const entry = { timer, resolve };
      this.waiters.add(entry);
    });
  }

  reportError(co, tag) {
    const msg = lua.lua_gettop(co) > 0 ? (jstring(co, -1) || 'unknown Lua error') : 'unknown Lua error';
    this.host.log('[lua error] ' + tag + ': ' + msg);
    if (lua.lua_gettop(co) > 0) lua.lua_pop(co, 1);
  }

  deactivate(profileName) {
    this.deadline = Date.now() + 1000;
    this.dispatch('PROFILE_DEACTIVATED', profileName, 'profile');
    const L = this.L;
    setTimeout(() => {
      if (this.profile && this.profile.name === profileName) this.abort();
      if (L && this.L === L) this.host.log('[lua] sandbox released: ' + profileName);
    }, 1100);
  }

  abort() {
    this.aborted = true;
    for (const w of this.waiters) { clearTimeout(w.timer); w.resolve(null); }
    this.waiters.clear();
    this.coroutines.clear();
    this.eventQueue = [];
    this.eventBusy = false;
    this.L = null;
  }
}

function clamp65535(n) { return Math.max(0, Math.min(65535, n)); }
function formatDate(fmt, d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return String(fmt)
    .replace(/%Y/g, String(d.getFullYear())).replace(/%m/g, pad(d.getMonth() + 1))
    .replace(/%d/g, pad(d.getDate())).replace(/%H/g, pad(d.getHours()))
    .replace(/%M/g, pad(d.getMinutes())).replace(/%S/g, pad(d.getSeconds()))
    .replace(/%b/g, d.toLocaleString('en', { month: 'short' }))
    .replace(/%a/g, d.toLocaleString('en', { weekday: 'short' }));
}
function isModifier(name, mods) {
  const n = String(name).toLowerCase();
  const map = { shift: 0, lshift: 1, rshift: 2, ctrl: 3, lctrl: 4, rctrl: 5, alt: 6, lalt: 7, ralt: 8 };
  const i = map[n];
  return i != null && mods[i] === '1';
}
function isLock(name, mods) {
  const map = { capslock: 9, numlock: 10, scrolllock: 11 };
  const i = map[String(name).toLowerCase()];
  return i != null && mods[i] === '1';
}
module.exports = { LuaEngine };
const { 