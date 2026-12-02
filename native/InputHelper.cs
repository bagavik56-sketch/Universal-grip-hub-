age: C#, file: InputHelper.cs, target: .NET Framework 4.7.2 x64, Windows 10/11
// Low-latency HID bridge: WH_MOUSE_LL / WH_KEYBOARD_LL / Raw Input, SendInput with scan codes.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

namespace UniversalGHub
{
    internal static class Native
    {
        internal const int WH_MOUSE_LL = 14, WH_KEYBOARD_LL = 13;
        internal const int WM_LBUTTONDOWN = 0x0201, WM_LBUTTONUP = 0x0202;
        internal const int WM_RBUTTONDOWN = 0x0204, WM_RBUTTONUP = 0x0205;
        internal const int WM_MBUTTONDOWN = 0x0207, WM_MBUTTONUP = 0x0208;
        internal const int WM_XBUTTONDOWN = 0x020B, WM_XBUTTONUP = 0x020C;
        internal const int WM_MOUSEWHEEL = 0x020A, WM_MOUSEHWHEEL = 0x020E;
        internal const uint TAG = 0x47485542; // "GHUB" injected-event marker

        internal delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
        internal delegate void WinEventProc(IntPtr hWinEventHook, uint eventType, IntPtr hwnd, int idObject, int idChild, uint dwEventThread, uint dwmsEventTime);

        [StructLayout(LayoutKind.Sequential)]
        internal struct POINT { public int x, y; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct MSLLHOOKSTRUCT
        {
            public POINT pt;
            public uint mouseData, flags, time;
            public UIntPtr dwExtraInfo;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct KBDLLHOOKSTRUCT
        {
            public uint vkCode, scanCode, flags, time;
            public UIntPtr dwExtraInfo;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct MOUSEINPUT
        {
            public int dx, dy;
            public uint mouseData, dwFlags, time;
            public UIntPtr dwExtraInfo;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct KEYBDINPUT
        {
            public ushort wVk, wScan;
            public uint dwFlags, time;
            public UIntPtr dwExtraInfo;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct HARDWAREINPUT { public uint uMsg; public ushort wParamL, wParamH; }
        [StructLayout(LayoutKind.Explicit)]
        internal struct INPUTUNION
        {
            [FieldOffset(0)] public MOUSEINPUT mi;
            [FieldOffset(0)] public KEYBDINPUT ki;
            [FieldOffset(0)] public HARDWAREINPUT hi;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct INPUT { public uint type; public INPUTUNION u; }

        [DllImport("user32.dll", SetLastError = true)] internal static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);
        [DllImport("user32.dll", SetLastError = true)] internal static extern bool UnhookWindowsHookEx(IntPtr hhk);
        [DllImport("user32.dll")] internal static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll", SetLastError = true)] internal static extern uint SendInput(uint nInputs, INPUT[] pInputs, int cbSize);
        [DllImport("user32.dll")] internal static extern short GetAsyncKeyState(int vKey);
        [DllImport("user32.dll")] internal static extern short GetKeyState(int vKey);
        [DllImport("user32.dll")] internal static extern bool GetCursorPos(out POINT lpPoint);
        [DllImport("user32.dll", SetLastError = true)] internal static extern bool SystemParametersInfo(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);
        [DllImport("user32.dll", SetLastError = true)] internal static extern bool SystemParametersInfo(uint uiAction, uint uiParam, ref int pvParam, uint fWinIni);
        [DllImport("kernel32.dll")] internal static extern IntPtr GetModuleHandle(string lpModuleName);
        [DllImport("user32.dll")] internal static extern IntPtr SetWinEventHook(uint eventMin, uint eventMax, IntPtr hmodWinEventProc, WinEventProc lpfnWinEventProc, uint idProcess, uint idThread, uint dwflags);
        [DllImport("user32.dll")] internal static extern bool UnhookWinEvent(IntPtr hWinEventHook);
        [DllImport("user32.dll")] internal static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")] internal static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
        [DllImport("kernel32.dll", SetLastError = true)] internal static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
        [DllImport("psapi.dll", EntryPoint = "GetModuleFileNameExW", SetLastError = true, CharSet = CharSet.Unicode)] internal static extern uint GetModuleFileNameEx(IntPtr hProc, IntPtr hModule, StringBuilder path, uint size);
        [DllImport("kernel32.dll")] internal static extern bool CloseHandle(IntPtr h);
        [DllImport("user32.dll", SetLastError = true)] internal static extern bool RegisterRawInputDevices(RAWINPUTDEVICE[] devices, uint count, uint size);
        [DllImport("user32.dll", SetLastError = true)] internal static extern uint GetRawInputData(IntPtr hRawInput, uint uiCommand, IntPtr pData, ref uint pcbSize, uint cbSizeHeader);
        [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW", SetLastError = true, CharSet = CharSet.Unicode)] internal static extern uint GetRawInputDeviceInfo(IntPtr hDevice, uint uiCommand, IntPtr pData, ref uint pcbSize);
        [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW", SetLastError = true, CharSet = CharSet.Unicode)] internal static extern uint GetRawInputDeviceInfo(IntPtr hDevice, uint uiCommand, StringBuilder pData, ref uint pcbSize);
        [DllImport("user32.dll", SetLastError = true)] internal static extern uint GetRawInputDeviceList(IntPtr pRawInputDeviceList, ref uint puiNumDevices, uint cbSize);

        [StructLayout(LayoutKind.Sequential)]
        internal struct RAWINPUTDEVICE { public ushort usUsagePage, usUsage; public uint dwFlags; public IntPtr hwndTarget; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct RAWINPUTHEADER { public uint dwType, dwSize; public IntPtr hDevice; public IntPtr wParam; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct RAWMOUSE
        {
            public ushort usButtonFlags, usButtonData;
            public uint ulRawButtons;
            public int lLastX, lLastY;
            public uint ulExtraInformation;
        }
        [StructLayout(LayoutKind.Explicit)]
        internal struct RAWINPUT
        {
            [FieldOffset(0)] public RAWINPUTHEADER header;
            [FieldOffset(24)] public RAWMOUSE mouse;
        }

        internal const uint KEYEVENTF_KEYUP = 0x0002, KEYEVENTF_EXTENDEDKEY = 0x0001, KEYEVENTF_SCANCODE = 0x0008;
        internal const uint RIDEV_INPUTSINK = 0x0000100;
        internal const uint WM_INPUT = 0x00FF;
        internal const uint RIM_TYPEMOUSE = 0;
        internal const uint RIDI_DEVICENAME = 0x20000007;
        internal const uint RIDI_DEVICEINFO = 0x2000000B;
        [StructLayout(LayoutKind.Sequential)]
        internal struct RAWINPUTDEVICELIST { public IntPtr hDevice; public uint dwType; }
        [StructLayout(LayoutKind.Sequential)]
        internal struct RID_DEVICE_INFO_MOUSE
        {
            public uint dwId, dwNumberOfButtons, dwSampleRate;
            [MarshalAs(UnmanagedType.Bool)] public bool fHasHorizontalWheel;
        }
        [StructLayout(LayoutKind.Sequential)]
        internal struct RID_DEVICE_INFO
        {
            public uint cbSize;
            public uint dwType;
            public RID_DEVICE_INFO_MOUSE mouse;
        }
        internal const uint SPI_GETMOUSESPEED = 0x0070, SPI_SETMOUSESPEED = 0x0071;
        internal const uint SPIF_UPDATEINIFILE = 0x01, SPIF_SENDCHANGE = 0x02;
        internal const uint RI_MOUSE_LEFT_DOWN = 0x0001, RI_MOUSE_LEFT_UP = 0x0002;
        internal const uint RI_MOUSE_RIGHT_DOWN = 0x0004, RI_MOUSE_RIGHT_UP = 0x0008;
        internal const uint RI_MOUSE_MIDDLE_DOWN = 0x0010, RI_MOUSE_MIDDLE_UP = 0x0020;
        internal const uint RI_MOUSE_BUTTON_4_DOWN = 0x0040, RI_MOUSE_BUTTON_4_UP = 0x0080;
        internal const uint RI_MOUSE_BUTTON_5_DOWN = 0x0100, RI_MOUSE_BUTTON_5_UP = 0x0200;
        internal const uint RI_MOUSE_WHEEL = 0x0400;
        internal const uint RI_MOUSE_HWHEEL = 0x0800;
    }

    internal sealed class Binding
    {
        internal string Type = "none";
        internal string Data = "";
    }

    public sealed class HelperForm : Form
    {
        private static readonly object OutLock = new object();
        private static readonly Dictionary<string, Dictionary<string, Binding>> Bindings =
            new Dictionary<string, Dictionary<string, Binding>> {
                { "default", new Dictionary<string, Binding>() }, { "gshift", new Dictionary<string, Binding>() }
            };
        private static string gshiftButton = "";
        private static bool calibrating;
        private static readonly HashSet<string> heldButtons = new HashSet<string>();
        private static IntPtr mouseHook, keyboardHook, foregroundHook;
        private static Native.HookProc mouseProc, keyboardProc;
        private static Native.WinEventProc fgProc;
        private static int rawButtonState;
        private static readonly Dictionary<IntPtr, string> deviceNames = new Dictionary<IntPtr, string>();
        private static string lastDeviceKey = "";
        private static string targetDeviceKey = "";
        private static readonly HashSet<string> macroHeld = new HashSet<string>();
        private static readonly HashSet<string> toggledMacros = new HashSet<string>();
        private static readonly Dictionary<string, string> repeatingMacros = new Dictionary<string, string>();
        private static HelperForm instance;

        internal static void Write(params string[] fields)
        {
            lock (OutLock)
            {
                Console.WriteLine(string.Join("|", fields));
                Console.Out.Flush();
            }
        }

        [STAThread]
        public static void Main()
        {
            instance = new HelperForm();
            Application.Run(instance);
        }

        internal HelperForm()
        {
            Text = "Universal Grip Hub HID Bridge";
            FormBorderStyle = FormBorderStyle.None;
            ShowInTaskbar = false;
            Opacity = 0;
            Size = new System.Drawing.Size(1, 1);
            StartPosition = FormStartPosition.Manual;
            Location = new System.Drawing.Point(-32000, -32000);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            try
            {
                string module = Native.GetModuleHandle(null) == IntPtr.Zero ? "" : "user32.dll";
                mouseProc = MouseHook;
                keyboardProc = KeyboardHook;
                mouseHook = Native.SetWindowsHookEx(Native.WH_MOUSE_LL, mouseProc, Native.GetModuleHandle(module), 0);
                keyboardHook = Native.SetWindowsHookEx(Native.WH_KEYBOARD_LL, keyboardProc, Native.GetModuleHandle(module), 0);
                fgProc = ForegroundChanged;
                foregroundHook = Native.SetWinEventHook(0x0003, 0x0003, IntPtr.Zero, fgProc, 0, 0, 0);
                var device = new Native.RAWINPUTDEVICE[1];
                device[0].usUsagePage = 1; device[0].usUsage = 2;
                device[0].dwFlags = Native.RIDEV_INPUTSINK; device[0].hwndTarget = Handle;
                Native.RegisterRawInputDevices(device, 1, (uint)Marshal.SizeOf(typeof(Native.RAWINPUTDEVICE)));
                var poll = new System.Threading.Timer(s => EmitState(), null, 50, 30);
                ReportForeground();
                Write("ready", (Marshal.SizeOf(typeof(Native.INPUT))).ToString());
                var reader = new Thread(ReadCommands) { IsBackground = true };
                reader.Start();
            }
            catch (Exception ex) { Write("fatal", ex.Message.Replace('\n', ' ')); }
        }

        protected override void OnHandleDestroyed(EventArgs e)
        {
            if (mouseHook != IntPtr.Zero) Native.UnhookWindowsHookEx(mouseHook);
            if (keyboardHook != IntPtr.Zero) Native.UnhookWindowsHookEx(keyboardHook);
            if (foregroundHook != IntPtr.Zero) Native.UnhookWinEvent(foregroundHook);
            base.OnHandleDestroyed(e);
        }

        protected override void WndProc(ref Message m)
        {
            if (m.Msg == Native.WM_INPUT) { HandleRawInput(m.LParam); return; }
            base.WndProc(ref m);
        }

        private static void ReadCommands()
        {
            string line;
            while ((line = Console.In.ReadLine()) != null)
            {
                try { HandleCommand(line); }
                catch (Exception ex) { Write("log", "command error: " + ex.Message); }
            }
        }

        private static void HandleCommand(string line)
        {
            string[] p = line.Split('|');
            switch (p[0])
            {
                case "exit": ClosePending(); Environment.Exit(0); break;
                case "clearbinds":
                    lock (Bindings) { Bindings["default"].Clear(); Bindings["gshift"].Clear(); }
                    break;
                case "bind":
                    if (p.Length >= 5) lock (Bindings)
                        Bindings[p[1]][p[2]] = new Binding { Type = p[3], Data = p[4] };
                    break;
                case "gshift": gshiftButton = p.Length > 1 ? p[1] : ""; break;
                case "calibrate": calibrating = p.Length > 1 && p[1] == "1"; break;
                case "target": targetDeviceKey = p.Length > 1 ? p[1].ToUpperInvariant() : ""; break;
                case "devinfo": ReportAllDevices(); break;
                case "dpispeed":
                    if (p.Length > 1)
                    {
                        int speed = Math.Max(1, Math.Min(20, ParseInt(p[1])));
                        Native.SystemParametersInfo(Native.SPI_SETMOUSESPEED, 0, new IntPtr(speed), Native.SPIF_UPDATEINIFILE | Native.SPIF_SENDCHANGE);
                        Write("ack", "dpispeed" + speed);
                    }
                    break;
                case "key":
                    if (p.Length >= 3) { SendKeys(p[2], p[1] == "1"); Write("ack", p[2]); }
                    break;
                case "keyvk":
                    if (p.Length >= 3) { SendVirtualKey(ParseInt(p[2]), p[1] == "1"); Write("ack", "vk" + p[2]); }
                    break;
                case "mouse":
                    if (p.Length >= 4) SendMouseButton(ParseInt(p[1]), p[2] == "1", ParseInt(p[3]));
                    break;
                case "move":
                    if (p.Length >= 3) SendMouseMove(ParseInt(p[1]), ParseInt(p[2]), false);
                    break;
                case "moveabs":
                    if (p.Length >= 3) SendMouseMove(ParseInt(p[1]), ParseInt(p[2]), true);
                    break;
                case "wheel":
                    if (p.Length > 1) SendWheel(ParseInt(p[1]), false);
                    break;
                case "sys":
                    if (p.Length > 1) SendSystem(p[1]);
                    break;
                case "abort":
                    lock (macroHeld)
                    {
                        foreach (string stroke in macroHeld) SendStroke(stroke, true);
                        macroHeld.Clear();
                    }
                    lock (repeatingMacros) repeatingMacros.Clear();
                    lock (toggledMacros) toggledMacros.Clear();
                    break;
            }
        }

        private static int ParseInt(string s) { int v; return int.TryParse(s, out v) ? v : 0; }

        private static void ClosePending()
        {
            if (mouseHook != IntPtr.Zero) Native.UnhookWindowsHookEx(mouseHook);
            if (keyboardHook != IntPtr.Zero) Native.UnhookWindowsHookEx(keyboardHook);
            if (foregroundHook != IntPtr.Zero) Native.UnhookWinEvent(foregroundHook);
        }

        private static string Layer { get { return heldButtons.Contains(gshiftButton) ? "gshift" : "default"; } }

        private static bool ShouldSuppress(string button, bool down, out Binding binding)
        {
            binding = null;
            // Calibration observes the physical event; it must never swallow the click.
            Binding found;
            lock (Bindings)
            {
                if (!Bindings[Layer].TryGetValue(button, out found)) return false;
                if (button == gshiftButton) return true;
            }
            if (found.Type == "none" || found.Type == "pass") return false;
            binding = found;
            return down || found.Type == "keys" || found.Type == "sys" || found.Type == "gbutton" || found.Type == "macro" || found.Type == "profile" || found.Type == "launch" || found.Type == "dpi" || found.Type == "suppress";
        }

        private static void ReportCalibration(string button)
        {
            if (!calibrating) return;
            Write("calib", button);
            calibrating = false;
            Write("calibdone");
        }

        private static void Fire(string button, bool down, int extra = 0)
        {
            if (down) heldButtons.Add(button); else heldButtons.Remove(button);
            Write("evt", button, down ? "1" : "0", Layer, extra.ToString());
            if (down) ReportCalibration(button);
        }

        private static void HandleRawMouseButton(string button, bool down, int extra = 0)
        {
            bool wasCalibrating = calibrating;
            Binding binding;
            bool suppress = ShouldSuppress(button, down, out binding);
            Fire(button, down, extra);
            if (binding != null && !wasCalibrating) ExecuteBinding(button, binding, down);
            // Raw Input cannot suppress the OS action; bindings are injected alongside it in this mode.
        }

        private static IntPtr MouseHook(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                // In raw-input route mode, the low-level hook must not duplicate or globally remap events.
                if (!string.IsNullOrEmpty(targetDeviceKey)) return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
                var data = (Native.MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(Native.MSLLHOOKSTRUCT));
                if ((uint)data.dwExtraInfo != Native.TAG)
                {
                    int msg = (int)wParam;
                    string button = null; bool down = false; int extra = 0;
                    switch (msg)
                    {
                        case Native.WM_LBUTTONDOWN: button = "mouse1"; down = true; break;
                        case Native.WM_LBUTTONUP: button = "mouse1"; break;
                        case Native.WM_RBUTTONDOWN: button = "mouse2"; down = true; break;
                        case Native.WM_RBUTTONUP: button = "mouse2"; break;
                        case Native.WM_MBUTTONDOWN: button = "mouse3"; down = true; break;
                        case Native.WM_MBUTTONUP: button = "mouse3"; break;
                        case Native.WM_XBUTTONDOWN:
                            button = (data.mouseData >> 16) == 1 ? "mouse4" : "mouse5"; down = true; break;
                        case Native.WM_XBUTTONUP:
                            button = (data.mouseData >> 16) == 1 ? "mouse4" : "mouse5"; break;
                        case Native.WM_MOUSEWHEEL:
                            button = ((int)data.mouseData >> 16) > 0 ? "wheelup" : "wheeldown"; down = true; extra = (int)data.mouseData >> 16; break;
                        case Native.WM_MOUSEHWHEEL:
                            button = ((int)data.mouseData >> 16) > 0 ? "tiltright" : "tiltleft"; down = true; extra = (int)data.mouseData >> 16; break;
                    }
                    if (button != null)
                    {
                        bool wasCalibrating = calibrating;
                        Binding binding;
                        bool suppress = ShouldSuppress(button, down, out binding);
                        if (button == gshiftButton && !wasCalibrating) suppress = true;
                        if (msg == Native.WM_MOUSEWHEEL || msg == Native.WM_MOUSEHWHEEL)
                        {
                            heldButtons.Remove(button);
                            Write("evt", button, "1", Layer, extra.ToString());
                            ReportCalibration(button);
                        }
                        else Fire(button, down);
                        if (binding != null && !wasCalibrating) ExecuteBinding(button, binding, down);
                        if (suppress && !wasCalibrating) return new IntPtr(1);
                    }
                }
            }
            return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
        }

        private static IntPtr KeyboardHook(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0)
            {
                var k = (Native.KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(Native.KBDLLHOOKSTRUCT));
                if ((uint)k.dwExtraInfo == Native.TAG) return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
            }
            return Native.CallNextHookEx(IntPtr.Zero, nCode, wParam, lParam);
        }

        private static string DeviceName(IntPtr hDevice)
        {
            string deviceName;
            if (!deviceNames.TryGetValue(hDevice, out deviceName))
            {
                uint size = 0;
                Native.GetRawInputDeviceInfo(hDevice, Native.RIDI_DEVICENAME, IntPtr.Zero, ref size);
                if (size > 0)
                {
                    var sb = new StringBuilder((int)size);
                    Native.GetRawInputDeviceInfo(hDevice, Native.RIDI_DEVICENAME, sb, ref size);
                    deviceName = sb.ToString();
                    deviceNames[hDevice] = deviceName;
                }
            }
            return deviceName;
        }

        private static void ReportAllDevices()
        {
            uint count = 0;
            int entrySize = Marshal.SizeOf(typeof(Native.RAWINPUTDEVICELIST));
            Native.GetRawInputDeviceList(IntPtr.Zero, ref count, (uint)entrySize);
            if (count == 0) return;
            IntPtr list = Marshal.AllocHGlobal((int)(count * entrySize));
            try
            {
                if (Native.GetRawInputDeviceList(list, ref count, (uint)entrySize) == uint.MaxValue) return;
                for (uint i = 0; i < count; i++)
                {
                    var entry = (Native.RAWINPUTDEVICELIST)Marshal.PtrToStructure(
                        IntPtr.Add(list, (int)(i * entrySize)), typeof(Native.RAWINPUTDEVICELIST));
                    if (entry.dwType != Native.RIM_TYPEMOUSE) continue;
                    uint infoSize = 0;
                    Native.GetRawInputDeviceInfo(entry.hDevice, Native.RIDI_DEVICEINFO, IntPtr.Zero, ref infoSize);
                    if (infoSize == 0) continue;
                    IntPtr infoPtr = Marshal.AllocHGlobal((int)infoSize);
                    try
                    {
                        if (Native.GetRawInputDeviceInfo(entry.hDevice, Native.RIDI_DEVICEINFO, infoPtr, ref infoSize) == uint.MaxValue) continue;
                        var info = (Native.RID_DEVICE_INFO)Marshal.PtrToStructure(infoPtr, typeof(Native.RID_DEVICE_INFO));
                        uint buttons = info.mouse.dwNumberOfButtons;
                        string name = DeviceName(entry.hDevice);
                        if (string.IsNullOrEmpty(name)) continue;
                        var vid = Regex.Match(name, @"VID_([0-9A-Fa-f]{4})");
                        var pid = Regex.Match(name, @"PID_([0-9A-Fa-f]{4})");
                        if (!vid.Success || !pid.Success) continue;
                        Write("devinfo", vid.Groups[1].Value.ToUpperInvariant(), pid.Groups[1].Value.ToUpperInvariant(),
                            buttons.ToString(), name.Replace('|', '/'));
                    }
                    finally { Marshal.FreeHGlobal(infoPtr); }
                }
            }
            finally { Marshal.FreeHGlobal(list); }
        }

        private static string ReportInputDevice(IntPtr hDevice)
        {
            string deviceName = DeviceName(hDevice);
            if (string.IsNullOrEmpty(deviceName)) return "";
            var vidMatch = Regex.Match(deviceName, @"VID_([0-9A-Fa-f]{4})");
            var pidMatch = Regex.Match(deviceName, @"PID_([0-9A-Fa-f]{4})");
            if (!vidMatch.Success || !pidMatch.Success) return "";
            string key = vidMatch.Groups[1].Value.ToUpperInvariant() + ":" + pidMatch.Groups[1].Value.ToUpperInvariant();
            if (key != lastDeviceKey)
            {
                lastDeviceKey = key;
                Write("dev", vidMatch.Groups[1].Value.ToUpperInvariant(), pidMatch.Groups[1].Value.ToUpperInvariant(), deviceName);
            }
            return key;
        }

        private static void HandleRawInput(IntPtr lParam)
        {
            uint size = 0;
            uint headerSize = (uint)Marshal.SizeOf(typeof(Native.RAWINPUTHEADER));
            Native.GetRawInputData(lParam, 0x10000000, IntPtr.Zero, ref size, headerSize);
            if (size == 0) return;
            IntPtr buffer = Marshal.AllocHGlobal((int)size);
            try
            {
                if (Native.GetRawInputData(lParam, 0x10000003, buffer, ref size, headerSize) != size) return;
                var input = (Native.RAWINPUT)Marshal.PtrToStructure(buffer, typeof(Native.RAWINPUT));
                if (input.header.dwType != Native.RIM_TYPEMOUSE) return;
                string deviceKey = ReportInputDevice(input.header.hDevice);
                if (!string.IsNullOrEmpty(targetDeviceKey) && deviceKey != targetDeviceKey) return;
                ushort flags = input.mouse.usButtonFlags;
                int current = (int)input.mouse.ulRawButtons;
                int changed = current ^ rawButtonState;
                rawButtonState = current;

                // In device-routed mode Raw Input owns standard buttons too (the low-level hook stands down).
                if (!string.IsNullOrEmpty(targetDeviceKey))
                {
                    if ((flags & Native.RI_MOUSE_LEFT_DOWN) != 0) HandleRawMouseButton("mouse1", true);
                    if ((flags & Native.RI_MOUSE_LEFT_UP) != 0) HandleRawMouseButton("mouse1", false);
                    if ((flags & Native.RI_MOUSE_RIGHT_DOWN) != 0) HandleRawMouseButton("mouse2", true);
                    if ((flags & Native.RI_MOUSE_RIGHT_UP) != 0) HandleRawMouseButton("mouse2", false);
                    if ((flags & Native.RI_MOUSE_MIDDLE_DOWN) != 0) HandleRawMouseButton("mouse3", true);
                    if ((flags & Native.RI_MOUSE_MIDDLE_UP) != 0) HandleRawMouseButton("mouse3", false);
                    if ((flags & Native.RI_MOUSE_BUTTON_4_DOWN) != 0) HandleRawMouseButton("mouse4", true);
                    if ((flags & Native.RI_MOUSE_BUTTON_4_UP) != 0) HandleRawMouseButton("mouse4", false);
                    if ((flags & Native.RI_MOUSE_BUTTON_5_DOWN) != 0) HandleRawMouseButton("mouse5", true);
                    if ((flags & Native.RI_MOUSE_BUTTON_5_UP) != 0) HandleRawMouseButton("mouse5", false);
                    if ((flags & Native.RI_MOUSE_WHEEL) != 0)
                    {
                        short delta = (short)input.mouse.usButtonData;
                        string name = delta > 0 ? "wheelup" : "wheeldown";
                        HandleRawMouseButton(name, true, delta / 120);
                        HandleRawMouseButton(name, false, delta / 120);
                    }
                }

                for (int bit = 6; bit <= 15; bit++)
                {
                    int mask = 1 << bit;
                    if ((changed & mask) == 0) continue;
                    HandleRawMouseButton("b" + (bit + 1).ToString(), (current & mask) != 0);
                }
                if ((flags & Native.RI_MOUSE_HWHEEL) != 0)
                {
                    short delta = (short)input.mouse.usButtonData;
                    HandleRawMouseButton(delta > 0 ? "tiltright" : "tiltleft", true, delta / 120);
                }
            }
            finally { Marshal.FreeHGlobal(buffer); }
        }

        private static void ForegroundChanged(IntPtr hook, uint type, IntPtr hwnd, int obj, int child, uint thread, uint time)
        {
            if (obj != 0 || child != 0) return;
            ReportForeground();
        }

        private static void ReportForeground()
        {
            IntPtr hwnd = Native.GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return;
            uint pid; Native.GetWindowThreadProcessId(hwnd, out pid);
            IntPtr proc = Native.OpenProcess(0x1000, false, pid);
            if (proc == IntPtr.Zero) return;
            try
            {
                var sb = new StringBuilder(32768);
                if (Native.GetModuleFileNameEx(proc, IntPtr.Zero, sb, (uint)sb.Capacity) > 0) Write("fg", sb.ToString());
            }
            finally { Native.CloseHandle(proc); }
        }

        private static void EmitState()
        {
            var sb = new StringBuilder();
            int[] vks = { 0x10, 0xA0, 0xA1, 0x11, 0xA2, 0xA3, 0x12, 0xA4, 0xA5, 0x14, 0x90, 0x91 };
            foreach (int vk in vks) { sb.Append(((Native.GetKeyState(vk) & 0x8000) != 0) ? '1' : '0'); }
            Native.POINT pt; Native.GetCursorPos(out pt);
            int mask = 0;
            string[] buttons = { "mouse1", "mouse2", "mouse3", "mouse4", "mouse5" };
            for (int i = 0; i < buttons.Length; i++) if (heldButtons.Contains(buttons[i])) mask |= 1 << i;
            int pointerSpeed = 10;
            Native.SystemParametersInfo(Native.SPI_GETMOUSESPEED, 0, ref pointerSpeed, 0);
            Write("state", sb.ToString(), mask.ToString(), pt.x.ToString(), pt.y.ToString(), Layer, pointerSpeed.ToString());
        }

        private static void ExecuteBinding(string button, Binding b, bool down)
        {
            if (b == null) return;
            if (b.Type == "keys") SendKeys(b.Data, down);
            else if (b.Type == "sys") { if (down) SendSystem(b.Data); }
            else if (b.Type == "macro") ExecuteMacro(button, b.Data, down);
            else if (b.Type == "profile" && down) Write("profilecycle", b.Data);
            else if (b.Type == "dpi" && down) Write("dpistep", b.Data, button);
        }

        private static void ExecuteMacro(string button, string data, bool down)
        {
            string[] parts = data.Split(new[] { '|' }, 2);
            string mode = parts[0] == "once" || parts[0] == "repeat" || parts[0] == "toggle" || parts[0] == "hold" ? parts[0] : "once";
            string encoded = parts.Length > 1 ? parts[1] : data;
            if (mode == "toggle")
            {
                if (!down) return;
                lock (toggledMacros)
                {
                    if (toggledMacros.Contains(button)) { toggledMacros.Remove(button); return; }
                    toggledMacros.Add(button);
                }
                ThreadPool.QueueUserWorkItem(_ => SendMacro(encoded));
                return;
            }
            if (mode == "repeat")
            {
                if (down)
                {
                    lock (repeatingMacros) repeatingMacros[button] = encoded;
                    ThreadPool.QueueUserWorkItem(_ => RepeatMacro(button));
                }
                else lock (repeatingMacros) repeatingMacros.Remove(button);
                return;
            }
            if (mode == "hold")
            {
                string phases = down
                    ? string.Join(";", encoded.Split(';').Where(t => t.StartsWith("D") || t.StartsWith("S")))
                    : string.Join(";", encoded.Split(';').Where(t => t.StartsWith("U")));
                ThreadPool.QueueUserWorkItem(_ => SendMacro(phases));
                return;
            }
            if (down) ThreadPool.QueueUserWorkItem(_ => SendMacro(encoded));
        }

        private static void RepeatMacro(string button)
        {
            while (true)
            {
                string encoded;
                lock (repeatingMacros) { if (!repeatingMacros.TryGetValue(button, out encoded)) return; }
                SendMacro(encoded);
                Thread.Sleep(40);
            }
        }

        private static void SendKeys(string strokes, bool down)
        {
            string[] list = strokes.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries);
            if (list.Length == 0) return;
            if (down)
                foreach (string s in list) SendStroke(s, false);
            else
                for (int i = list.Length - 1; i >= 0; i--) SendStroke(list[i], true);
        }

        private static void SendVirtualKey(int vk, bool up)
        {
            Native.INPUT[] input = new Native.INPUT[1];
            input[0].type = 1;
            input[0].u.ki.wVk = (ushort)vk;
            input[0].u.ki.dwFlags = up ? Native.KEYEVENTF_KEYUP : 0;
            input[0].u.ki.dwExtraInfo = new UIntPtr(Native.TAG);
            Native.SendInput(1, input, Marshal.SizeOf(typeof(Native.INPUT)));
        }

        private static void SendStroke(string token, bool up)
        {
            string[] p = token.Split(',');
            ushort scan = (ushort)ParseInt(p[0]);
            uint flags = Native.KEYEVENTF_SCANCODE | (p.Length > 1 && p[1] == "1" ? Native.KEYEVENTF_EXTENDEDKEY : 0u) | (up ? Native.KEYEVENTF_KEYUP : 0u);
            lock (macroHeld) { if (up) macroHeld.Remove(token); else macroHeld.Add(token); }
            Native.INPUT[] inputs = new Native.INPUT[1];
            inputs[0].type = 1;
            inputs[0].u.ki.wScan = scan;
            inputs[0].u.ki.dwFlags = flags;
            inputs[0].u.ki.dwExtraInfo = new UIntPtr(Native.TAG);
            Native.SendInput(1, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
        }

        private static void SendMacro(string data)
        {
            foreach (string token in data.Split(new[] { ';' }, StringSplitOptions.RemoveEmptyEntries))
            {
                if (token.StartsWith("S")) { Thread.Sleep(Math.Max(0, Math.Min(60000, ParseInt(token.Substring(1))))); continue; }
                if (token.StartsWith("D")) SendStroke(token.Substring(1), false);
                if (token.StartsWith("U")) SendStroke(token.Substring(1), true);
            }
        }

        private static void SendMouseButton(int index, bool down, int data)
        {
            Native.INPUT[] inputs = new Native.INPUT[1];
            inputs[0].type = 0;
            inputs[0].u.mi.dwFlags = down
                ? (index == 1 ? 0x0002u : index == 2 ? 0x0008u : index == 3 ? 0x0020u : 0x0080u)
                : (index == 1 ? 0x0004u : index == 2 ? 0x0010u : index == 3 ? 0x0040u : 0x0100u);
            inputs[0].u.mi.mouseData = (uint)(index >= 4 ? (index == 4 ? 1 : 2) << 16 : 0);
            inputs[0].u.mi.dwExtraInfo = new UIntPtr(Native.TAG);
            Native.SendInput(1, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
        }

        private static void SendMouseMove(int dx, int dy, bool absolute)
        {
            Native.INPUT[] inputs = new Native.INPUT[1];
            inputs[0].type = 0;
            inputs[0].u.mi.dx = dx; inputs[0].u.mi.dy = dy;
            inputs[0].u.mi.dwFlags = absolute ? 0x8001u : 0x0001u;
            inputs[0].u.mi.dwExtraInfo = new UIntPtr(Native.TAG);
            Native.SendInput(1, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
        }

        private static void SendWheel(int clicks, bool horizontal)
        {
            Native.INPUT[] inputs = new Native.INPUT[1];
            inputs[0].type = 0;
            inputs[0].u.mi.dwFlags = horizontal ? 0x1000u : 0x0800u;
            inputs[0].u.mi.mouseData = (uint)(clicks * 120);
            inputs[0].u.mi.dwExtraInfo = new UIntPtr(Native.TAG);
            Native.SendInput(1, inputs, Marshal.SizeOf(typeof(Native.INPUT)));
        }

        private static void SendSystem(string action)
        {
            ushort scan; uint ext = Native.KEYEVENTF_EXTENDEDKEY;
            switch (action)
            {
                case "volumeup": scan = 0x30; break;
                case "volumedown": scan = 0x2e; break;
                case "mute": scan = 0x2d; break;
                case "playpause": scan = 0x22; break;
                case "nexttrack": scan = 0x19; break;
                case "prevtrack": scan = 0x10; break;
                default: return;
            }
            foreach (bool up in new[] { false, true })
            {
                Native.INPUT[] input = new Native.INPUT[1];
                input[0].type = 1;
                input[0].u.ki.wScan = scan;
                input[0].u.ki.dwFlags = Native.KEYEVENTF_SCANCODE | ext | (up ? Native.KEYEVENTF_KEYUP : 0);
                input[0].u.ki.dwExtraInfo = new UIntPtr(Native.TAG);
                Native.SendInput(1, input, Marshal.SizeOf(typeof(Native.INPUT)));
            }
        }
    }
}
{
  "nam