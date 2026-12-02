 game/app discovery: Steam VDF/ACF, Epic manifests, registry uninstall keys, Start Menu shortcuts.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const SYSTEM_ROOT = process.env.SystemRoot || 'C:\\Windows';
const POWERSHELL = path.join(SYSTEM_ROOT, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const REG = path.join(SYSTEM_ROOT, 'System32', 'reg.exe');

function run(cmd, args, timeout = 6000) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
  } catch (e) { return e.stdout ? String(e.stdout) : ''; }
}
function uniq(apps) {
  const seen = new Set();
  return apps.filter(a => {
    if (!a.exe || !fs.existsSync(a.exe)) return false;
    const key = path.resolve(a.exe).toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key); return true;
  });
}
function firstExe(dir, preferred) {
  if (!dir || !fs.existsSync(dir)) return null;
  if (preferred) {
    const direct = path.join(dir, preferred);
    if (fs.existsSync(direct)) return direct;
    const recursive = findExeRecursive(dir, path.basename(preferred));
    if (recursive) return recursive;
  }
  try {
    const files = fs.readdirSync(dir, { withFileTypes: true });
    const exes = files.filter(f => f.isFile() && f.name.toLowerCase().endsWith('.exe') && !/uninstall|crash|setup|redist|helper/i.test(f.name));
    if (exes.length) return path.join(dir, exes[0].name);
    for (const d of files.filter(f => f.isDirectory() && !/redist|directx|_commonredist/i.test(f.name))) {
      const found = firstExe(path.join(dir, d.name));
      if (found) return found;
    }
  } catch (_) {}
  return null;
}
function findExeRecursive(dir, name, depth = 0) {
  if (depth > 3 || !fs.existsSync(dir)) return null;
  try {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) return p;
      if (entry.isDirectory()) { const hit = findExeRecursive(p, name, depth + 1); if (hit) return hit; }
    }
  } catch (_) {}
  return null;
}
function vdfValues(text, key) {
  const out = [];
  const re = new RegExp('"' + key + '"\\s+"([^"]+)"', 'gi');
  let m; while ((m = re.exec(text))) out.push(m[1]);
  return out;
}

function scanSteam() {
  const roots = [];
  const custom = path.join(process.env['ProgramFiles(x86)'] || '', 'Steam', 'steamapps', 'libraryfolders.vdf');
  const local = path.join(os.homedir(), 'AppData', 'Local', 'Steam');
  if (fs.existsSync(custom)) roots.push(custom);
  if (fs.existsSync(local)) {
    const steamapps = path.join(local, 'steamapps');
    if (fs.existsSync(steamapps)) roots.push(path.join(steamapps, 'libraryfolders.vdf'));
  }
  const apps = [];
  for (const vdf of roots) {
    if (!fs.existsSync(vdf)) continue;
    let text = '';
    try { text = fs.readFileSync(vdf, 'utf8'); } catch (_) { continue; }
    for (const library of vdfValues(text, 'path')) {
      const folder = path.join(library, 'steamapps');
      if (!fs.existsSync(folder)) continue;
      for (const file of fs.readdirSync(folder).filter(f => /^appmanifest_\d+\.acf$/i.test(f))) {
        try {
          const raw = fs.readFileSync(path.join(folder, file), 'utf8');
          const name = vdfValues(raw, 'name')[0];
          const installdir = vdfValues(raw, 'installdir')[0];
          const exe = firstExe(path.join(folder, 'common', installdir || ''));
          if (name && exe) apps.push({ name, exe, source: 'Steam' });
        } catch (_) {}
      }
    }
  }
  return apps;
}

function scanEpic() {
  const base = path.join(process.env['ProgramData'] || 'C:\\ProgramData', 'Epic', 'EpicGamesLauncher', 'Data', 'Manifests');
  const apps = [];
  if (!fs.existsSync(base)) return apps;
  for (const file of fs.readdirSync(base).filter(f => f.toLowerCase().endsWith('.item'))) {
    try {
      const m = JSON.parse(fs.readFileSync(path.join(base, file), 'utf8'));
      const dir = m.InstallLocation;
      const exe = firstExe(dir, m.LaunchExecutable || m.LaunchExecutableAlternate);
      if (m.DisplayName && exe) apps.push({ name: m.DisplayName, exe, source: 'Epic' });
    } catch (_) {}
  }
  return apps;
}

function scanRegistry() {
  const keys = [
    'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
    'HKCU\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
  ];
  const apps = [];
  for (const key of keys) {
    const out = run(REG, ['query', key, '/s']);
    let name = null, icon = null;
    for (const line of out.split(/\r?\n/)) {
      if (/HKEY_/.test(line)) { name = null; icon = null; continue; }
      const nm = line.match(/^\s*DisplayName\s+REG_SZ\s+(.+)$/i);
      const ic = line.match(/^\s*DisplayIcon\s+REG_SZ\s+(.+)$/i);
      const il = line.match(/^\s*InstallLocation\s+REG_SZ\s+(.+)$/i);
      if (nm) name = nm[1].trim();
      if (ic) icon = ic[1].trim().replace(/^-?\d+$/, '').replace(/"/g, '').trim();
      if (il && name && !icon) { const exe = firstExe(il[1].trim()); if (exe) { apps.push({ name: name.trim(), exe, source: 'Registry' }); name = null; } }
      if (ic && name) {
        let exe = icon.split(',')[0];
        if (exe.toLowerCase().endsWith('.exe') && fs.existsSync(exe)) apps.push({ name: name.trim(), exe, source: 'Registry' });
        name = null; icon = null;
      }
    }
  }
  return apps;
}

function scanStartMenu() {
  const roots = [
    path.join(process.env['ProgramData'] || 'C:\\ProgramData', 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    path.join(os.homedir(), 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Start Menu', 'Programs')
  ];
  const script = `
$sh = New-Object -ComObject WScript.Shell
$roots = @(${roots.map(r => "'" + r.replace(/'/g, "''") + "'").join(',')})
foreach ($r in $roots) {
  if (-not (Test-Path $r)) { continue }
  Get-ChildItem -LiteralPath $r -Recurse -Filter *.lnk -ErrorAction SilentlyContinue | ForEach-Object {
    try { $s = $sh.CreateShortcut($_.FullName); if ($s.TargetPath -like '*.exe') { Write-Output ($_.BaseName + '|||' + $s.TargetPath) } } catch {}
  }
}`;
  const out = run(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', script], 12000);
  return out.split(/\r?\n/).filter(Boolean).map(line => {
    const [name, exe] = line.split('|||');
    return name && exe ? { name: name.trim(), exe: exe.trim(), source: 'Start Menu' } : null;
  }).filter(Boolean);
}

function scanLaunchers() {
  const apps = [];
  const candidates = [
    ['Riot Client', path.join(os.homedir(), 'AppData', 'Local', 'Riot Games', 'Riot Client', 'RiotClientServices.exe')],
    ['League of Legends', path.join('C:\\Riot Games', 'League of Legends', 'LeagueClient.exe')],
    ['Battle.net', path.join('C:\\Program Files (x86)', 'Battle.net', 'Battle.net.exe')],
    ['EA App', path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'Electronic Arts', 'EA Desktop', 'EADesktop.exe')],
    ['Ubisoft Connect', path.join('C:\\Program Files (x86)', 'Ubisoft', 'Ubisoft Connect', 'UbisoftConnect.exe')]
  ];
  for (const [name, exe] of candidates) if (fs.existsSync(exe)) apps.push({ name, exe, source: 'Launcher' });
  return apps;
}

async function scanInstalledApps() {
  const all = [...scanSteam(), ...scanEpic(), ...scanLaunchers(), ...scanRegistry(), ...scanStartMenu()];
  return uniq(all).slice(0, 160);
}

module.exports = { scanInstalledApps };
@font-fa