// Finds the tops of open windows (Windows only) so pets can walk on them.
// Uses koffi, which calls Windows' own user32/dwmapi functions without any
// compiling. If anything here fails, window walking is simply turned off.
const { screen } = require('electron');

let w32 = null;
const SKIP_CLASSES = new Set(['Shell_TrayWnd', 'Shell_SecondaryTrayWnd', 'Progman', 'WorkerW']);
const WS_EX_TRANSPARENT = 0x20;
const WS_EX_TOOLWINDOW = 0x80;

function init() {
  if (process.platform !== 'win32') return false;
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    const dwmapi = koffi.load('dwmapi.dll');
    koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
    koffi.proto('bool __stdcall EnumWindowsProc(void *hwnd, intptr_t lParam)');
    w32 = {
      koffi,
      EnumWindows: user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)'),
      IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(void *hwnd)'),
      IsIconic: user32.func('bool __stdcall IsIconic(void *hwnd)'),
      IsZoomed: user32.func('bool __stdcall IsZoomed(void *hwnd)'),
      GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(void *hwnd)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(void *hwnd, void *buf, int max)'),
      GetWindowLongW: user32.func('long __stdcall GetWindowLongW(void *hwnd, int index)'),
      GetWindowRect: user32.func('bool __stdcall GetWindowRect(void *hwnd, _Out_ RECT *rect)'),
      DwmGetRect: dwmapi.func('long __stdcall DwmGetWindowAttribute(void *hwnd, uint32_t attr, _Out_ RECT *pv, uint32_t cb)'),
      DwmGetInt: dwmapi.func('long __stdcall DwmGetWindowAttribute(void *hwnd, uint32_t attr, _Out_ int32_t *pv, uint32_t cb)'),
    };
    return true;
  } catch (err) {
    console.warn('Window walking is off:', err.message);
    w32 = null;
    return false;
  }
}

// All visible top-level windows, front-most first.
function listWindows(ownAddr) {
  const out = [];
  const cls = Buffer.alloc(512);
  w32.EnumWindows((hwnd) => {
    try {
      const addr = w32.koffi.address(hwnd);
      if (addr === ownAddr) return true;
      if (!w32.IsWindowVisible(hwnd) || w32.IsIconic(hwnd)) return true;
      const cloaked = [0];
      w32.DwmGetInt(hwnd, 14 /* DWMWA_CLOAKED */, cloaked, 4);
      if (cloaked[0]) return true; // hidden (e.g. on another virtual desktop)
      const exStyle = w32.GetWindowLongW(hwnd, -20 /* GWL_EXSTYLE */);
      if (exStyle & WS_EX_TRANSPARENT) return true; // click-through overlays
      const r = {};
      // Visible frame without the invisible resize border; fall back to the plain rect.
      if (w32.DwmGetRect(hwnd, 9 /* DWMWA_EXTENDED_FRAME_BOUNDS */, r, 16) !== 0) w32.GetWindowRect(hwnd, r);
      const n = w32.GetClassNameW(hwnd, cls, 256);
      out.push({
        id: addr.toString(),
        rect: { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top },
        className: cls.toString('utf16le', 0, n * 2),
        titled: w32.GetWindowTextLengthW(hwnd) > 0,
        tool: !!(exStyle & WS_EX_TOOLWINDOW),
        maximized: w32.IsZoomed(hwnd),
      });
    } catch {
      // ignore windows we can't read
    }
    return true;
  }, 0);
  return out;
}

// Remove [a, b] from a list of [left, right] segments.
function subtract(segs, a, b) {
  const out = [];
  for (const [l, r] of segs) {
    if (b <= l || a >= r) { out.push([l, r]); continue; }
    if (a > l) out.push([l, a]);
    if (b < r) out.push([b, r]);
  }
  return out;
}

// Walkable window tops ("ledges"), in the pet window's own coordinates:
// [{ win, wx, x1, x2, y }] where wx is the window's left edge.
function getLedges(petWin) {
  if (!w32 || !petWin || petWin.isDestroyed()) return [];
  const own = petWin.getNativeWindowHandle();
  const ownAddr = own.length >= 8 ? own.readBigUInt64LE(0) : BigInt(own.readUInt32LE(0));
  const wb = petWin.getBounds();
  const wins = listWindows(ownAddr)
    .filter((w) => w.titled && !w.tool && !SKIP_CLASSES.has(w.className) && w.rect.width > 0)
    .map((w) => ({ ...w, d: screen.screenToDipRect(petWin, w.rect) }));

  const ledges = [];
  wins.forEach((w, i) => {
    const d = w.d;
    if (w.maximized || d.width < 120 || d.height < 60) return;
    if (d.y < wb.y + 40) return; // too close to the top of the screen to stand on
    const y = d.y;
    let segs = [[d.x, d.x + d.width]];
    // Hide the parts covered by windows in front of this one.
    for (let j = 0; j < i; j++) {
      const a = wins[j].d;
      if (a.y <= y && a.y + a.height > y) segs = subtract(segs, a.x, a.x + a.width);
    }
    for (const [l, r] of segs) {
      if (r - l >= 50) ledges.push({ win: w.id, wx: d.x - wb.x, x1: l - wb.x, x2: r - wb.x, y: y - wb.y });
    }
  });
  return ledges;
}

module.exports = { init, getLedges };
