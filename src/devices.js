ws HID device discovery. Returns physical pointing devices with VID/PID and known mouse profiles.
const path = require('path');
const { execFileSync } = require('child_process');

const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const STANDARD_BUTTONS = [
  { id: 'mouse1', label: 'G1', name: 'Left Click' },
  { id: 'mouse2', label: 'G2', name: 'Right Click' },
  { id: 'mouse3', label: 'G3', name: 'Middle Click' },
  { id: 'mouse4', label: 'G4', name: 'Side Back' },
  { id: 'mouse5', label: 'G5', name: 'Side Forward' }
];
const HARPY_BUTTONS = [
  ...STANDARD_BUTTONS,
  { id: 'b6', label: 'G6', name: 'DPI Button' }
];

const KNOWN = [
  {
    vid: '30FA', pid: '1440', name: 'Kreo Harpy', buttons: 6, profile: 'harpy', rgb: true, authoritative: true,
    buttonList: HARPY_BUTTONS,
    dpi: { min: 400, max: 12800, levels: [400, 800, 1600, 3200, 6400, 12800], base: 12800 },
    note: 'Gaming mouse · 6 buttons (one DPI button) · RGB · vendor HID macro interface'
  },
  {
    vid: '046D', pid: 'C231', name: 'Logitech Mouse', buttons: 5, profile: 'logitech', rgb: false,
    buttonList: STANDARD_BUTTONS,
    dpi: { min: 400, max: 3200, levels: [400, 800, 1600, 3200], base: 3200 },
    note: 'Standard Logitech HID mouse · no RGB'
  }
];
const UNIVERSAL = {
  buttons: 5, rgb: false, buttonList: STANDARD_BUTTONS,
  dpi: { min: 400, max: 3200, levels: [400, 800, 1600, 3200], base: 3200 }
};

function knownDevice(vid, pid) { return KNOWN.find(d => d.vid === vid && d.pid === pid); }

// Build the exact physical button list for a detected mouse. Extra buttons get G6…Gn ids.
function buttonListFor(count, known) {
  const total = Math.max(3, Math.min(32, Number(count) || 5));
  const named = known?.buttonList || [];
  const list = STANDARD_BUTTONS.slice(0, Math.min(total, 5));
  for (let i = 6; i <= total; i++) {
    const id = 'b' + i;
    list.push({ id, label: 'G' + i, name: named.find(b => b.id === id)?.name || `Extra Button ${i}` });
  }
  return list;
}

const GENERIC_NAMES = /^(hid-compliant mouse|mouse|usb mouse|usb input device|ps\/2 compatible mouse)$/i;
function displayName(pnpName, wmiName, maker, known) {
  if (known) return known.name;
  const clean = s => (s || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim();
  let name = clean(pnpName);
  if (!name || GENERIC_NAMES.test(name)) {
    const vendor = clean(maker);
    if (vendor && !/^(standard|generic)/i.test(vendor)) name = vendor + ' Mouse';
    else if (wmiName && !GENERIC_NAMES.test(clean(wmiName))) name = clean(wmiName);
    else name = name || 'HID Mouse';
  }
  return name;
}

// Higher DPI must mean higher pointer speed. 10 is Windows neutral.
function dpiSpeedFor(currentDpi, info = UNIVERSAL) {
  const base = info.dpi?.base || 3200;
  const current = Math.max(info.dpi?.min || 400, Math.min(info.dpi?.max || 3200, Number(currentDpi) || base));
  return Math.max(1, Math.min(20, Math.round((10 * current) / base)));
}

function scanDevices(rawInfo = {}, overrides = {}) {
  const script = `
$pointing = @{}
Get-CimInstance Win32_PointingDevice | ForEach-Object {
  $v='';$p=''
  if ($_.DeviceID -match 'VID_([0-9A-F]{4})') { $v=$Matches[1] }
  if ($_.DeviceID -match 'PID_([0-9A-F]{4})') { $p=$Matches[1] }
  if ($v -and $p) { $pointing[$v+':'+$p] = [pscustomobject]@{ Buttons=[int]$_.NumberOfButtons; Name=[string]$_.Name; Maker=[string]$_.Manufacturer } }
}
$items = Get-CimInstance Win32_PnPEntity | Where-Object {
  $_.Present -eq $true -and $_.DeviceID -match 'VID_[0-9A-F]{4}&PID_[0-9A-F]{4}' -and
  $_.Name -match 'mouse|pointing'
}
foreach ($d in $items) {
  $id = $d.DeviceID
  $vendorId = ''
  $productId = ''
  if ($id -match 'VID_([0-9A-F]{4})') { $vendorId = $Matches[1] }
  if ($id -match 'PID_([0-9A-F]{4})') { $productId = $Matches[1] }
  $buttons = 0; $pointName = ''; $maker = ''
  $key = $vendorId + ':' + $productId
  if ($pointing.ContainsKey($key)) {
    $buttons = $pointing[$key].Buttons
    $pointName = $pointing[$key].Name
    $maker = $pointing[$key].Maker
  }
  Write-Output ($d.Name + '|||' + $id + '|||' + $vendorId + '|||' + $productId + '|||' + $buttons + '|||' + $pointName + '|||' + $maker)
}`;
  let out = '';
  try {
    out = execFileSync(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], {
      encoding: 'utf8', timeout: 8000, windowsHide: true, maxBuffer: 4 * 1024 * 1024
    });
  } catch (_) {}

  const seen = new Set();
  const devices = [];
  for (const line of out.split(/\r?\n/).filter(Boolean)) {
    const [name, id, vid, pid, wmiButtons, wmiName, maker] = line.split('|||').map(s => (s || '').trim());
    if (!vid || !pid) continue;
    const key = vid + ':' + pid;
    if (seen.has(key)) continue;
    seen.add(key);
    const known = knownDevice(vid, pid);
    const raw = rawInfo[key] || {};
    const detected = Number(wmiButtons) || Number(raw.buttons) || 0;
    // Known devices keep their vendor button count; unknown devices use the count from Windows.
    const override = Number(overrides[key]) || 0;
    // A Windows-reported count wins unless the profile is authoritative (vendor buttons Windows cannot see).
    const count = override || (detected && !(known && known.authoritative) ? detected : (known ? known.buttons : UNIVERSAL.buttons));
    devices.push({
      id: key,
      vid, pid,
      name: displayName(name, wmiName, maker, known),
      rawName: [name, wmiName, raw.rawName].filter(Boolean).join(' · '),
      deviceId: id,
      buttons: count,
      buttonList: buttonListFor(count, known),
      connection: /USB\\/i.test(id) ? 'Wired USB' : /BTHENUM|BLUETOOTH/i.test(id) ? 'Wireless Bluetooth' : 'Wireless HID',
      profile: known?.profile || 'universal',
      rgb: known ? known.rgb : UNIVERSAL.rgb,
      dpi: known?.dpi || UNIVERSAL.dpi,
      note: known?.note || `${count}-button HID pointing device · universal mapping`,
      known: !!known
    });
  }
  return devices;
}

module.exports = { scanDevices, KNOWN, UNIVERSAL, dpiSpeedFor, buttonListFor, displayName };
// G HUB