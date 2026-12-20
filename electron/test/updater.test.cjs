const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");
const { createUpdater, updatesEnabled } = require("../updater.cjs");

function setup({ check, download, response = 1 } = {}) {
  const calls = { download: 0, install: [], messages: [], errors: [] };
  const autoUpdater = Object.assign(new EventEmitter(), {
    checkForUpdates: check ?? (async () => ({ isUpdateAvailable: false })),
    downloadUpdate: async () => { calls.download += 1; await download?.(); },
    quitAndInstall: (...args) => calls.install.push(args),
  });
  const dialog = {
    showMessageBox: async (options) => { calls.messages.push(options); return { response }; },
    showErrorBox: (title, message) => calls.errors.push({ title, message }),
  };
  const log = { info() {}, warn() {}, error() {}, debug() {} };
  return { autoUpdater, calls, updater: createUpdater({ autoUpdater, dialog, log }) };
}

const available = (version) => async () => ({ isUpdateAvailable: true, updateInfo: { version } });

test("las actualizaciones solo se activan en la aplicación empaquetada de Windows o AppImage", () => {
  assert.equal(updatesEnabled({ isPackaged: true, platform: "win32", env: {} }), true);
  assert.equal(updatesEnabled({ isPackaged: false, platform: "win32", env: {} }), false);
  assert.equal(updatesEnabled({ isPackaged: true, platform: "win32", env: { REPO_BOARD_DISABLE_UPDATES: "1" } }), false);
  assert.equal(updatesEnabled({ isPackaged: true, platform: "darwin", env: {} }), false);
  assert.equal(updatesEnabled({ isPackaged: true, platform: "linux", env: {} }), false);
  assert.equal(updatesEnabled({ isPackaged: true, platform: "linux", env: { APPIMAGE: "/app.AppImage" } }), true);
});

test("configura la descarga manual y no reinicia la aplicación al instalar al salir", () => {
  const { autoUpdater } = setup();
  assert.equal(autoUpdater.autoDownload, false);
  assert.equal(autoUpdater.autoInstallOnAppQuit, true);
  assert.equal(autoUpdater.autoRunAppAfterInstall, false);
  assert.doesNotThrow(() => autoUpdater.emit("error", new Error("sin red")));
});

test("descarga la versión nueva y reinicia solo si el usuario acepta", async () => {
  const { updater, calls } = setup({ check: available("2.1.0"), response: 0 });
  await updater.check();
  assert.equal(calls.download, 1);
  assert.match(calls.messages[0].message, /2\.1\.0/);
  assert.deepEqual(calls.install, [[true, true]]);
});

test("«Más tarde» no instala ni vuelve a preguntar en las comprobaciones automáticas", async () => {
  const { updater, calls } = setup({ check: available("2.1.0"), response: 1 });
  await updater.check();
  await updater.check();
  assert.equal(calls.download, 1);
  assert.equal(calls.messages.length, 1);
  assert.deepEqual(calls.install, []);
  await updater.check({ manual: true });
  assert.equal(calls.messages.length, 2);
  assert.equal(calls.download, 1);
});

test("sin actualización solo avisa en la comprobación manual", async () => {
  const { updater, calls } = setup();
  await updater.check();
  assert.equal(calls.messages.length, 0);
  await updater.check({ manual: true });
  assert.match(calls.messages[0].message, /última versión/);
});

test("un fallo de red se registra y solo se muestra en la comprobación manual", async () => {
  const { updater, calls } = setup({ check: async () => { throw new Error("sin red"); } });
  await updater.check();
  assert.deepEqual(calls.errors, []);
  await updater.check({ manual: true });
  assert.match(calls.errors[0].message, /sin red/);
  await updater.check();
});

test("no lanza comprobaciones simultáneas", async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let checks = 0;
  const { updater } = setup({ check: async () => { checks += 1; await gate; return { isUpdateAvailable: false }; } });
  const first = updater.check();
  await updater.check();
  release();
  await first;
  assert.equal(checks, 1);
});
