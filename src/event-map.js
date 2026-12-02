 assigns a physical control to ONE event family. We mirror that here.
const { gArg, mouseArg, M_ARG } = require('./keymap');
const BUTTON_BIT = { mouse1: 0, mouse2: 1, mouse3: 2, mouse4: 3, mouse5: 4 };

function planEvent(button, binding = {}, gshiftButton = '', gEmulation = false) {
  if (!button || button === gshiftButton) return { g: null, mouse: null, m: null, suppressed: true };
  if (gEmulation || binding.type === 'gbutton') {
    const target = parseInt(binding.data, 10);
    return {
      g: Number.isInteger(target) && target >= 1 && target <= 18 ? target : gArg(button),
      mouse: null,
      m: M_ARG[button] || null,
      suppressed: false
    };
  }
  return { g: null, mouse: mouseArg(button), m: null, suppressed: false };
}

module.exports = { planEvent, BUTTON_BIT };
<!doctyp