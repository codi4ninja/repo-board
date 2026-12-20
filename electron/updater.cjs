const FIRST_CHECK_DELAY = 30_000;
const CHECK_INTERVAL = 6 * 60 * 60 * 1000;

// macOS no se incluye hasta que los paquetes se firmen y notaricen.
function updatesEnabled({ isPackaged, platform, env }) {
  if (!isPackaged || env.REPO_BOARD_DISABLE_UPDATES === "1") return false;
  return platform === "win32" || (platform === "linux" && Boolean(env.APPIMAGE));
}

function createUpdater({ autoUpdater, dialog, log = console }) {
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.autoRunAppAfterInstall = false;
  autoUpdater.logger = log;
  // Sin un oyente, EventEmitter lanzaría una excepción; los fallos se registran y tratan en check().
  autoUpdater.on("error", () => {});

  let busy = false;
  let downloadedVersion;
  let offeredVersion;
  let timers = [];

  async function offerRestart(version) {
    offeredVersion = version;
    const { response } = await dialog.showMessageBox({
      type: "info",
      title: "Repo Board",
      message: `Repo Board ${version} está lista para instalarse.`,
      detail: "Reinicia para actualizar ahora. Si eliges más tarde, se instalará al salir de la aplicación.",
      buttons: ["Reiniciar ahora", "Más tarde"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) autoUpdater.quitAndInstall(true, true);
  }

  async function check({ manual = false } = {}) {
    if (busy) {
      if (manual) await dialog.showMessageBox({ type: "info", title: "Repo Board", message: "Ya se está buscando o descargando una actualización." });
      return;
    }
    busy = true;
    try {
      const result = await autoUpdater.checkForUpdates();
      if (!result?.isUpdateAvailable) {
        if (manual) await dialog.showMessageBox({ type: "info", title: "Repo Board", message: "Ya tienes la última versión de Repo Board." });
        return;
      }
      const { version } = result.updateInfo;
      if (downloadedVersion !== version) {
        await autoUpdater.downloadUpdate();
        downloadedVersion = version;
      }
      if (manual || offeredVersion !== version) await offerRestart(version);
    } catch (error) {
      log.error("No se pudo actualizar Repo Board:", error);
      if (manual) dialog.showErrorBox("Repo Board", `No se pudo buscar o descargar la actualización: ${error.message}`);
    } finally {
      busy = false;
    }
  }

  function start() {
    stop();
    const first = setTimeout(() => void check(), FIRST_CHECK_DELAY);
    const periodic = setInterval(() => void check(), CHECK_INTERVAL);
    timers = [first, periodic];
    for (const timer of timers) timer.unref?.();
  }

  function stop() {
    for (const timer of timers) { clearTimeout(timer); clearInterval(timer); }
    timers = [];
  }

  return { check, start, stop };
}

module.exports = { CHECK_INTERVAL, FIRST_CHECK_DELAY, createUpdater, updatesEnabled };
