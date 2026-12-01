const { app, BrowserWindow, Tray, Menu, ipcMain, screen, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const SPRITE = require('./sprite');
const CONFIG = require('./config');
const windowsHelper = require('./windows');

let win = null;
let tray = null;

const statePath = () => path.join(app.getPath('userData'), 'pet-state.json');

function loadState() {
  try {
    return JSON.parse(fs.readFileSync(statePath(), 'utf8'));
  } catch {
    return null; // first run
  }
}

function saveState(state) {
  try {
    fs.writeFileSync(statePath(), JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('Could not save pet state:', err);
  }
}

function createWindow() {
  const { bounds } = screen.getPrimaryDisplay();
  win = new BrowserWindow({
    // Covers the whole screen, taskbar included, so Pip can fly anywhere and
    // swimmers can swim along the taskbar. It's see-through and click-through.
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    hasShadow: false,
    skipTaskbar: true,
    focusable: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true);
  // Let clicks fall through to the desktop, but still tell us where the mouse is
  // so the renderer can switch click-through off while hovering the pet.
  win.setIgnoreMouseEvents(true, { forward: true });
  // Windows can shrink a new window so it stops at the taskbar. Ask again for
  // the full screen now that it exists.
  win.setBounds(bounds);
  win.loadFile(path.join(__dirname, 'index.html'));
}

// Build the tray icon straight from the pet's pixel art.
function makeTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4); // BGRA
  const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  const colors = { O: hex(CONFIG.COLORS.outline), B: hex(CONFIG.COLORS.body), L: hex(CONFIG.COLORS.light) };
  const rows = SPRITE.BODY;
  const yOff = 2;
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      const c = colors[ch];
      if (!c) return;
      const i = ((y + yOff) * size + x) * 4;
      buf[i] = c[2]; buf[i + 1] = c[1]; buf[i + 2] = c[0]; buf[i + 3] = 255;
    });
  });
  for (const [x, y] of SPRITE.FACE.eyesOpen) {
    const i = ((y + yOff) * size + x) * 4;
    const c = hex(CONFIG.COLORS.eye);
    buf[i] = c[2]; buf[i + 1] = c[1]; buf[i + 2] = c[0]; buf[i + 3] = 255;
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function createTray() {
  tray = new Tray(makeTrayIcon());
  tray.setToolTip(CONFIG.PET_NAME);
  const send = (cmd) => win && win.webContents.send('pet-command', cmd);
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Feed selected pet', click: () => send('feed') },
    { label: 'Add another egg', click: () => send('add-egg') },
    { label: 'Remove selected pet', click: () => send('remove-pet') },
    { type: 'separator' },
    { label: 'Make hungry (testing)', click: () => send('make-hungry') },
    { label: 'Evolve (testing)', click: () => send('grow') },
    { label: 'Devolve (testing)', click: () => send('devolve') },
    { label: 'Show/hide test buttons', click: () => send('toggle-buttons') },
    {
      label: 'Become form (testing)',
      submenu: Object.entries(CONFIG.FORMS).map(([id, f]) => ({
        label: `${f.name} (${f.plan})`,
        click: () => send(`form:${id}`),
      })),
    },
    { label: 'Start over with a new egg', click: () => send('new-egg') },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

ipcMain.handle('load-state', () => loadState());
// Where the taskbar is: the work area is the screen minus the taskbar.
ipcMain.handle('get-screen', () => {
  const { bounds, workArea } = screen.getPrimaryDisplay();
  // Where the window really ended up, so the pet can line up with the taskbar
  // even if Windows didn't let the window cover it.
  return { bounds, workArea, window: win ? win.getBounds() : bounds };
});
ipcMain.on('save-state', (_e, state) => saveState(state));
ipcMain.on('set-click-through', (_e, ignore) => {
  if (win) win.setIgnoreMouseEvents(ignore, { forward: true });
});

// Only one pet at a time.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.whenReady().then(() => {
    createWindow();
    createTray();
    // Tell the pets where the tops of open windows are, a few times a second.
    if (windowsHelper.init()) {
      setInterval(() => {
        if (!win || win.isDestroyed()) return;
        try {
          win.webContents.send('ledges', windowsHelper.getLedges(win));
        } catch (err) {
          console.warn('Could not read windows:', err.message);
        }
      }, 150);
    }
  });
  app.on('window-all-closed', () => app.quit());
}
