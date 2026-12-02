// Compiles the C# HID bridge with the .NET Framework compiler shipped with Windows.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const source = path.join(root, 'native', 'InputHelper.cs');
const outDir = path.join(root, 'native', 'bin');
const dll = path.join(outDir, 'InputHelper.dll');
const csc = path.join(process.env.SystemRoot || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');

fs.mkdirSync(outDir, { recursive: true });
execFileSync(csc, [
  '/nologo', '/target:library', '/optimize+',
  '/out:' + dll,
  '/r:System.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll',
  source
], { stdio: 'inherit', windowsHide: true });
console.log('helper library: ' + dll);
