const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const Module = require("node:module");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");

async function until(predicate, message) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(message);
}

test("cerrar oculta la ventana, la bandeja la restaura y salir detiene los servicios", { timeout: 45_000 }, async (t) => {
  const data = await mkdtemp(join(tmpdir(), "repo-board-main-test-"));
  const originalEnv = { ...process.env };
  process.env.DATA_DIR = join(data, "source");
  process.env.GITHUB_TOKEN = "";

  const app = new EventEmitter();
  app.setName = () => {};
  app.getPath = () => data;
  app.requestSingleInstanceLock = () => true;
  app.whenReady = () => Promise.resolve();
  app.quit = () => app.emit("before-quit");

  let window;
  let tray;
  class BrowserWindow extends EventEmitter {
    constructor(options) {
      super();
      this.options = options;
      this.webContents = new EventEmitter();
      this.webContents.setWindowOpenHandler = () => {};
      window = this;
    }
    show() { this.visible = true; }
    hide() { this.visible = false; }
    focus() {}
    isMinimized() { return false; }
    removeMenu() { this.menuRemoved = true; }
    async loadURL(url) { this.url = url; }
  }
  class Tray extends EventEmitter {
    constructor(icon) { super(); this.icon = icon; tray = this; }
    setImage(icon) { this.icon = icon; }
    setToolTip(text) { this.tooltip = text; }
    setContextMenu(menu) { this.menu = menu; }
  }
  const trayIcon = {};
  const trayAlertIcon = {};
  const icon = { isEmpty: () => false, resize: () => trayIcon };
  const alertIcon = { isEmpty: () => false, resize: () => trayAlertIcon };
  const electron = {
    app, BrowserWindow, Tray,
    dialog: { showErrorBox: (title, message) => { throw new Error(`${title}: ${message}`); } },
    Menu: { buildFromTemplate: (items) => items },
    nativeImage: { createFromPath: (path) => path.endsWith("icon-alert.png") ? alertIcon : icon },
    session: { defaultSession: { setPermissionRequestHandler: () => {} } },
    shell: { openExternal: async () => {} },
  };
  const originalLoad = Module._load;
  Module._load = function (request, ...args) {
    return request === "electron" ? electron : originalLoad.call(this, request, ...args);
  };
  try {
    require("../main.cjs");
  } finally {
    Module._load = originalLoad;
  }
  t.after(async () => {
    app.quit();
    await until(async () => {
      try { await fetch("http://127.0.0.1:3000/api/health"); return false; } catch { return true; }
    }, "La API no se detuvo");
    process.env = originalEnv;
    await rm(data, { recursive: true, force: true });
  });

  await until(() => window?.visible, "La ventana no se mostró");
  assert.equal(window.url, "http://127.0.0.1:5173");
  assert.equal(window.menuRemoved, true);
  assert.equal(window.options.icon, icon);
  assert.equal(tray.icon, trayIcon);
  assert.equal(window.options.webPreferences.nodeIntegration, false);
  let prevented = false;
  window.emit("close", { preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(window.visible, false);
  assert.equal((await fetch("http://127.0.0.1:3000/api/health")).status, 200);
  const db = new Database(join(data, "data", "repo-board.sqlite"));
  try {
    const now = new Date().toISOString();
    const insertSpace = db.prepare("INSERT INTO spaces (name, created_at) VALUES (?, ?)");
    const firstSpace = insertSpace.run("Primero", now).lastInsertRowid;
    const secondSpace = insertSpace.run("Segundo", now).lastInsertRowid;
    const insertRepo = db.prepare("INSERT INTO repos (space_id, owner, name) VALUES (?, ?, ?)");
    const firstRepo = insertRepo.run(firstSpace, "test", "first").lastInsertRowid;
    const secondRepo = insertRepo.run(secondSpace, "test", "second").lastInsertRowid;
    const insertEvent = db.prepare("INSERT INTO events (repo_id, type, reference, payload, created_at, seen) VALUES (?, 'pr_new', 'test', '{}', ?, ?)");
    insertEvent.run(firstRepo, now, 0);
    insertEvent.run(secondRepo, now, 0);
    insertEvent.run(firstRepo, now, 1);
    insertEvent.run(999999, now, 0);
    const headers = { origin: "http://127.0.0.1:3000", "x-repo-board": "1" };
    assert.deepEqual(await (await fetch("http://127.0.0.1:3000/api/events/unread-count", { headers })).json(), { count: 2 });
    await until(() => tray.icon === trayAlertIcon, "El icono no mostró los avisos pendientes");
    assert.equal(tray.tooltip, "Repo Board: 2 avisos pendientes");
    db.prepare("UPDATE events SET seen = 1 WHERE repo_id IN (?, ?)").run(firstRepo, secondRepo);
    await until(() => tray.icon === trayIcon, "El icono no se restauró al leer los avisos");
    assert.equal(tray.tooltip, "Repo Board");
  } finally {
    db.close();
  }
  tray.emit("double-click");
  assert.equal(window.visible, true);
  tray.menu.find((item) => item.label === "Salir").click();
  await until(async () => {
    try { await fetch("http://127.0.0.1:3000/api/health"); return false; } catch { return true; }
  }, "La API no se detuvo al salir");
});
