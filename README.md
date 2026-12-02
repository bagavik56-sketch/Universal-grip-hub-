# Universal Grip Hub (UGH · All Mouse Script Control)

Hardware-agnostic Windows desktop app: a G HUB-style profile engine, Lua scripting and a C# HID bridge that works with any standard HID mouse — wired or wireless, Logitech or not.

## What it does

- Detects the connected pointing devices through Windows PnP / WMI and Raw Input, including their real names, connection type and physical button count.
- Renders Button Assignments from the detected button list only: a 3-button mouse gets G1–G3, a 6-button mouse G1–G6, and so on. Disconnect or swap a mouse and the diagram regenerates.
- Per-profile Lua engine (fengari / Lua 5.1) with G HUB-compatible `OnEvent`, `EnablePrimaryMouseButtonEvents`, G/M events, macros, MKey, lock-key tracking and cancellable Sleep.
- Low-latency `WH_MOUSE_LL` + Raw Input bridge with scan-code `SendInput`, `dwExtraInfo` tagging, G-Shift layers, suppression and G-button mapping.
- Foreground app auto-switching, device-specific DPI ranges, G-key click bind, live button press feedback, RGB controls when the device supports it.
- Config lives in `%APPDATA%\universal-grip-hub\profiles.json`; older `universal-g-hub` configs are migrated on first launch.

## Build

Requires Windows x64, Node.js and npm.

```bat
npm install
npm run build
```

Output in `publish\`:

- `Universal Grip Hub Setup.exe` — NSIS per-user installer.
- `Universal Grip Hub.exe` — portable single-file build.

`npm start` runs the app from source. `npm run rebuild-helper` compiles `native\InputHelper.cs` into `native\bin\InputHelper.dll`; the build script does this automatically.

## Install on another system

Copy `Universal Grip Hub Setup.exe` to the target Windows PC and run it. It installs the app, Desktop and Start menu shortcuts, and needs no extra downloads. The portable exe can be used instead with no installation.

## Layout

- `main.js` — Electron main process, profiles, IPC, device refresh and helper bridge.
- `src\lua-engine.js` — fengari runtime and the Lua API surface.
- `src\event-map.js` — physical-button to Lua event planning.
- `src\keymap.js` — scan codes, G/M argument numbering and button maps.
- `src\devices.js` — HID discovery, name cleanup, button-list generation and DPI mapping.
- `src\app.js`, `src\index.html`, `src\styles.css` — renderer UI.
- `native\InputHelper.cs` — hooks, Raw Input, suppression, macros and `SendInput`.
- `tools\compile-helper.js` — C# helper compiler.
- `build\icon.png` — executable / window / tray icon.

## License

Source is released as-is. The Flaticon icon credits are recorded in `src\assets\icons\CREDITS.json`.
