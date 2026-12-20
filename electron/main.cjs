const { app, BrowserWindow, dialog, Menu, nativeImage, session, shell, Tray } = require("electron");
const { spawn } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const { createServer } = require("node:net");
const { dirname, join, resolve } = require("node:path");
const { parseEnv } = require("node:util");
const { applyInstallerLanguage } = require("./install-language.cjs");
const { acquireStorageGuard, importData, selectInitialData } = require("./migration.cjs");
const { createUpdater, updatesEnabled } = require("./updater.cjs");

app.setName("Repo Board");
if (app.isPackaged) {
  const userDataDir = app.commandLine.getSwitchValue("user-data-dir");
  if (userDataDir) app.setPath("userData", resolve(userDataDir));
}
const root = resolve(__dirname, "..");
const origin = "http://127.0.0.1:5173";
let window;
let tray;
let updater;
let quitting = false;
let trayTimer;
const children = new Set();

function showWindow() {
  if (!window) return;
  window.show();
  if (window.isMinimized()) window.restore();
  window.focus();
}

function startChild(name, args, options) {
  const executable = app.isPackaged ? join(process.resourcesPath, process.platform === "win32" ? "node.exe" : "node") : "node";
  const child = spawn(executable, args, { ...options, windowsHide: true, stdio: ["ignore", "inherit", "inherit", "ipc"] });
  children.add(child);
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Tiempo de espera agotado al iniciar ${name}.`)), 30_000);
    child.once("message", (message) => {
      clearTimeout(timer);
      if (message === "ready") resolve();
      else reject(new Error(`Respuesta de inicio inesperada de ${name}.`));
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", () => { clearTimeout(timer); reject(new Error(`${name} terminó antes de estar disponible.`)); });
  });
  child.once("error", (error) => fail(new Error(`No se pudo iniciar ${name}: ${error.message}`, { cause: error })));
  child.once("exit", (code, signal) => {
    children.delete(child);
    if (!quitting) fail(new Error(`${name} terminó inesperadamente (código ${code}, señal ${signal}).`));
  });
  return ready;
}

function fail(error) {
  if (quitting) return;
  quitting = true;
  console.error(error);
  dialog.showErrorBox("Repo Board", error.message);
  app.quit();
}

async function ensurePortAvailable(port) {
  const server = createServer();
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port, exclusive: true }, resolve);
    });
  } catch (error) {
    if (error.code === "EADDRINUSE") throw new Error(`El puerto ${port} está ocupado. Detén el servidor de desarrollo antes de continuar.`, { cause: error });
    throw error;
  }
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

function openExternal(url) {
  try {
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) return;
    void shell.openExternal(parsed.href).catch((error) => {
      console.error("No se pudo abrir el enlace:", error);
      dialog.showErrorBox("Repo Board", `No se pudo abrir el enlace: ${error.message}`);
    });
  } catch (error) {
    console.error("Enlace no válido:", error);
  }
}

async function start() {
  const envFile = join(root, ".env");
  const fileEnv = !app.isPackaged && existsSync(envFile) ? parseEnv(readFileSync(envFile, "utf8")) : {};
  const env = { ...fileEnv, ...process.env };
  const source = resolve(root, env.DATA_DIR || "./data");
  const destination = join(app.getPath("userData"), "data");

  const releaseGuard = await acquireStorageGuard();
  try {
    if (!app.isPackaged) await ensurePortAvailable(3000);
    await ensurePortAvailable(5173);
    if (app.isPackaged) {
      if (!await selectInitialData(dialog, destination)) { app.quit(); return; }
    } else {
      await importData(source, destination);
    }
  } finally {
    await releaseGuard();
  }

  const backend = app.isPackaged ? join(process.resourcesPath, "backend") : root;
  await startChild("La API", [join(backend, "electron", "api.cjs")], {
    cwd: backend,
    env: {
      ...env, DATA_DIR: destination, API_HOST: "127.0.0.1", API_PORT: app.isPackaged ? "5173" : "3000",
      ...(app.isPackaged ? {
        REPO_BOARD_STATIC_DIR: join(process.resourcesPath, "web"),
        REPO_BOARD_LOCAL_ROOT: app.getPath("documents"),
      } : {}),
    },
  });
  if (!app.isPackaged) {
    await startChild("La interfaz", [join(__dirname, "web.cjs")], {
      cwd: join(root, "apps", "web"),
      env,
    });
  }

  session.defaultSession.setPermissionRequestHandler((contents, permission, callback) => {
    callback(permission === "notifications" && contents.getURL().startsWith(`${origin}/`));
  });
  const icon = nativeImage.createFromPath(join(__dirname, "icon.png"));
  if (icon.isEmpty()) throw new Error("No se pudo cargar el icono de Repo Board.");
  const alertIcon = nativeImage.createFromPath(join(__dirname, "icon-alert.png"));
  if (alertIcon.isEmpty()) throw new Error("No se pudo cargar el icono de avisos de Repo Board.");
  window = new BrowserWindow({
    width: 1400,
    height: 900,
    show: false,
    icon,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  window.removeMenu();
  window.on("close", (event) => {
    if (!quitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url);
    return { action: "deny" };
  });
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) {
      event.preventDefault();
      openExternal(url);
    }
  });
  const trayIcon = icon.resize({ width: 32, height: 32, quality: "best" });
  const trayAlertIcon = alertIcon.resize({ width: 32, height: 32, quality: "best" });
  updater = updatesEnabled({ isPackaged: app.isPackaged, platform: process.platform, env: process.env })
    ? createUpdater({ autoUpdater: require("electron-updater").autoUpdater, dialog })
    : undefined;
  tray = new Tray(trayIcon);
  tray.setToolTip("Repo Board");
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "Abrir Repo Board", click: showWindow },
    ...(updater ? [{ label: "Buscar actualizaciones", click: () => void updater.check({ manual: true }) }] : []),
    { label: "Salir", click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on("double-click", showWindow);
  let lastCount;
  let countError = false;
  const updateTray = async () => {
    try {
      const response = await fetch(`${origin}/api/events/unread-count`, {
        headers: { Origin: origin, "X-Repo-Board": "1" },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const { count } = await response.json();
      if (!Number.isSafeInteger(count) || count < 0) throw new Error("Respuesta de avisos no válida.");
      if (quitting) return;
      if (count !== lastCount) {
        tray.setImage(count > 0 ? trayAlertIcon : trayIcon);
        tray.setToolTip(count > 0 ? `Repo Board: ${count} ${count === 1 ? "aviso pendiente" : "avisos pendientes"}` : "Repo Board");
        lastCount = count;
      }
      if (countError) console.info("Se ha recuperado la consulta de avisos de la bandeja.");
      countError = false;
    } catch (error) {
      if (!quitting && !countError) console.error("No se pudieron consultar los avisos de la bandeja:", error);
      countError = true;
    }
    if (!quitting) trayTimer = setTimeout(updateTray, 5000);
  };
  void updateTray();
  await window.loadURL(origin);
  if (app.isPackaged && process.platform === "win32") {
    await applyInstallerLanguage(window, origin, join(dirname(process.execPath), "repo-board-install-language"));
  }
  showWindow();
  updater?.start();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", showWindow);
  app.on("before-quit", () => {
    quitting = true;
    clearTimeout(trayTimer);
    updater?.stop();
    for (const child of children) child.kill();
  });
  app.whenReady().then(start).catch(fail);
}
