contextBridge, ipcRenderer } = require('electron');
const keymap = require('./keymap');
const listen = (channel, cb) => {
  const fn = (_e, arg) => cb(arg);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};
contextBridge.exposeInMainWorld('ghub', {
  keymap,
  ready: () => ipcRenderer.send('ui:ready'),
  act: (action, payload) => ipcRenderer.invoke('app:action', action, payload),
  pickExe: () => ipcRenderer.invoke('app:pick-exe'),
  onUpdated: cb => listen('app:updated', cb),
  onLog: cb => listen('lua:log', cb),
  onClear: cb => listen('lua:clear', cb),
  onSwitched: cb => listen('profile:switched', cb),
  onScanDone: cb => listen('scan:done', cb),
  onCalib: cb => listen('calib:button', cb),
  onCalibDone: cb => listen('calib:done', cb),
  onDevices: cb => listen('devices:updated', cb),
  onGkeyCaptured: cb => listen('gkey:captured', cb),
  onButtonActivity: cb => listen('button:activity', cb)
});
// Local