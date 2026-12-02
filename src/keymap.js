ame -> Set 1 scan code + extended flag, matching G HUB PressKey string names.
const KEYS = {};
const put = (name, scan, ext = 0) => { KEYS[name] = { scan, ext }; };

'abcdefghijklmnopqrstuvwxyz'.split('').forEach((c, i) => put(c, [0x1e,0x30,0x2e,0x20,0x12,0x21,0x22,0x23,0x17,0x24,0x25,0x26,0x32,0x31,0x18,0x19,0x10,0x13,0x1f,0x14,0x16,0x2f,0x11,0x2d,0x15,0x2c][i]));
put('0', 0x0b); [1,2,3,4,5,6,7,8,9].forEach((n,i)=>put(String(n), 0x02+i));
for (let i=1;i<=10;i++) put('f'+i, 0x3a+i);
put('f11', 0x57); put('f12', 0x58);
for (let i=13;i<=23;i++) put('f'+i, 0x63+i-13+1); // 0x64..0x6e
put('f24', 0x76);
Object.assign({}, {});
[['lctrl',0x1d,0],['rctrl',0x1d,1],['lshift',0x2a,0],['rshift',0x36,0],['lalt',0x38,0],['ralt',0x38,1],
 ['spacebar',0x39,0],['space',0x39,0],['enter',0x1c,0],['escape',0x01,0],['esc',0x01,0],['tab',0x0f,0],
 ['backspace',0x0e,0],['capslock',0x3a,0],['lwin',0x5b,1],['rwin',0x5c,1],['apps',0x5d,1],
 ['up',0x48,1],['down',0x50,1],['left',0x4b,1],['right',0x4d,1],
 ['home',0x47,1],['end',0x4f,1],['pageup',0x49,1],['pagedown',0x51,1],['insert',0x52,1],['delete',0x53,1],
 ['numlock',0x45,0],['scrolllock',0x46,0],['pause',0x45,1],['printscreen',0x37,1],
 ['numpad0',0x52,0],['numpad1',0x4f,0],['numpad2',0x50,0],['numpad3',0x51,0],['numpad4',0x4b,0],
 ['numpad5',0x4c,0],['numpad6',0x4d,0],['numpad7',0x47,0],['numpad8',0x48,0],['numpad9',0x49,0],
 ['numpadadd',0x4e,1],['numpadsubtract',0x4a,0],['numpadmultiply',0x37,0],['numpaddivide',0x35,1],
 ['numpaddecimal',0x53,0],['numpadenter',0x1c,1],
 ['minus',0x0c,0],['equal',0x0d,0],['lbracket',0x1a,0],['rbracket',0x1b,0],['backslash',0x2b,0],
 ['semicolon',0x27,0],['quote',0x28,0],['grave',0x29,0],['tilde',0x29,0],['comma',0x33,0],['period',0x34,0],['slash',0x35,1],
 ['lgui',0x5b,1],['rgui',0x5c,1],['appkey',0x5d,1],['non_us_slash',0x56,0],
 ['numslash',0x35,1],['numminus',0x4a,0],['numplus',0x4e,1],['numenter',0x1c,1],['numperiod',0x53,0],
 ...Array.from({length:10},(_,i)=>['num'+i, [0x52,0x4f,0x50,0x51,0x4b,0x4c,0x4d,0x47,0x48,0x49][i],0])
].forEach(([n,s,e])=>put(n,s,e));

// G HUB accepts integer scan codes directly.
function resolveKey(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return { scan: value & 0xff, ext: 0 };
  const n = String(value).toLowerCase().trim();
  if (KEYS[n]) return KEYS[n];
  if (/^0x[0-9a-f]+$/.test(n)) { const v = parseInt(n, 16); return { scan: v & 0xff, ext: (v >> 8) & 1 }; }
  if (/^\d+$/.test(n)) { const v = parseInt(n, 10); return { scan: v & 0xff, ext: (v >> 8) & 1 }; }
  return null;
}

function strokeString(values) {
  return values.map(resolveKey).filter(Boolean).map(k => `${k.scan},${k.ext}`).join(';');
}

const BUTTONS = [
  ['mouse1', 'G1 / Left Click'], ['mouse2', 'G2 / Right Click'], ['mouse3', 'G3 / Middle Click'],
  ['mouse4', 'G4 / Back (Mouse4)'], ['mouse5', 'G5 / Forward (Mouse5)'],
  ['g6', 'G6 / DPI Shift'], ['g7', 'G7 / DPI Down'], ['g8', 'G8 / DPI Up'], ['g9', 'G9 / Profile Cycle'],
  ['wheelup', 'Scroll Up'], ['wheeldown', 'Scroll Down'],
  ['tiltleft', 'Scroll Tilt Left'], ['tiltright', 'Scroll Tilt Right'],
  ['b6', 'Extra HID Button 6'], ['b7', 'Extra HID Button 7'], ['b8', 'Extra HID Button 8'], ['b9', 'Extra HID Button 9']
];

const G_BUTTONS = Array.from({ length: 18 }, (_, i) => ({
  id: i + 1,
  label: 'G' + (i + 1),
  hint: ['Left Click', 'Right Click', 'Middle Click', 'Back / XButton1', 'Forward / XButton2', 'DPI Shift', 'DPI Down', 'DPI Up', 'Profile Cycle'][i] || ('Extended G' + (i + 1))
}));

// G HUB event numbering differs from PressMouseButton numbering.
// G: G1 left, G2 right, G3 middle, G4 X1, G5 X2, G6..G9 DPI/profile, extras continue.
const G_ARG = {
  mouse1: 1, mouse2: 2, mouse3: 3, mouse4: 4, mouse5: 5,
  g6: 6, g7: 7, g8: 8, g9: 9,
  wheelup: 200, wheeldown: 201, tiltleft: 202, tiltright: 203
};
// MOUSE_BUTTON_* uses physical button numbers: 1 left, 2 middle, 3 right, 4 X1, 5 X2.
const MOUSE_ARG = {
  mouse1: 1, mouse2: 3, mouse3: 2, mouse4: 4, mouse5: 5,
  g6: 6, g7: 7, g8: 8, g9: 9,
  wheelup: 200, wheeldown: 201, tiltleft: 202, tiltright: 203
};
const M_ARG = { g6: 1, g7: 2, g8: 3 };

const extraIndex = (button) => { const m = /^b(\d+)$/.exec(String(button)); return m ? Number(m[1]) : null; };
function gArg(button) {
  if (G_ARG[button] != null) return G_ARG[button];
  const n = extraIndex(button);
  return n != null && n + 4 <= 18 ? n + 4 : null;
}
function mouseArg(button) {
  if (MOUSE_ARG[button] != null) return MOUSE_ARG[button];
  return extraIndex(button);
}
const LOGICAL = MOUSE_ARG;

module.exports = { KEYS, resolveKey, strokeString, BUTTONS, G_BUTTONS, LOGICAL, G_ARG, MOUSE_ARG, M_ARG, gArg, mouseArg };
‰PNG

