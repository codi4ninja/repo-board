const { constants, existsSync } = require("node:fs");
const { copyFile, mkdir, mkdtemp, rename, rm } = require("node:fs/promises");
const { createServer } = require("node:net");
const { dirname, join } = require("node:path");

async function acquireStorageGuard() {
  const server = createServer((socket) => socket.destroy());
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen({ host: "127.0.0.1", port: 3001, exclusive: true }, resolve);
    });
  } catch (error) {
    if (error.code === "EADDRINUSE") {
      throw new Error("Detén la otra instancia de Repo Board antes de iniciar la aplicación de escritorio.", { cause: error });
    }
    throw error;
  }
  return () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

async function importData(source, destination) {
  if (existsSync(destination)) return false;
  const database = join(source, "repo-board.sqlite");
  if (!existsSync(database)) return false;
  const key = [join(source, "auth", "github", "encryption.key"), join(source, "encryption.key")]
    .find((path) => existsSync(path));
  if (!key) throw new Error("No se puede importar la base: falta su clave de cifrado.");

  await mkdir(dirname(destination), { recursive: true });
  const staging = await mkdtemp(join(dirname(destination), "repo-board-import-"));
  try {
    await copyFile(database, join(staging, "repo-board.sqlite"), constants.COPYFILE_EXCL);
    for (const suffix of ["-journal", "-wal", "-shm"]) {
      if (existsSync(database + suffix)) {
        await copyFile(database + suffix, join(staging, "repo-board.sqlite" + suffix), constants.COPYFILE_EXCL);
      }
    }
    const keyDestination = join(staging, "auth", "github", "encryption.key");
    await mkdir(dirname(keyDestination), { recursive: true });
    await copyFile(key, keyDestination, constants.COPYFILE_EXCL);
    await rename(staging, destination);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return true;
}

async function selectInitialData(dialog, destination) {
  if (existsSync(destination)) return true;
  while (true) {
    const choice = await dialog.showMessageBox({
      type: "question",
      title: "Datos de Repo Board",
      message: "¿Quieres importar una carpeta de datos existente?",
      detail: "La base y su clave se copiarán sin modificar los archivos originales.",
      buttons: ["Seleccionar carpeta", "Empezar vacío", "Cancelar"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (choice.response === 2) return false;
    if (choice.response === 1) return true;
    const selected = await dialog.showOpenDialog({ title: "Selecciona la carpeta de datos de Repo Board", properties: ["openDirectory"] });
    if (selected.canceled) continue;
    if (!existsSync(join(selected.filePaths[0], "repo-board.sqlite"))) {
      dialog.showErrorBox("Repo Board", "La carpeta seleccionada no contiene repo-board.sqlite.");
      continue;
    }
    await importData(selected.filePaths[0], destination);
    return true;
  }
}

module.exports = { acquireStorageGuard, importData, selectInitialData };
