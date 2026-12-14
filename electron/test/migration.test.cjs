const assert = require("node:assert/strict");
const { mkdtemp, mkdir, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const { importData, selectInitialData } = require("../migration.cjs");

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "repo-board-migration-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return { source: join(root, "source"), destination: join(root, "desktop", "data") };
}

test("importa la base, los archivos de recuperación y la clave sin modificar el origen", async (t) => {
  const { source, destination } = await fixture(t);
  await mkdir(join(source, "auth", "github"), { recursive: true });
  await writeFile(join(source, "repo-board.sqlite"), "database");
  await writeFile(join(source, "repo-board.sqlite-journal"), "journal");
  await writeFile(join(source, "auth", "github", "encryption.key"), "key");
  assert.equal(await importData(source, destination), true);
  assert.equal(await readFile(join(destination, "repo-board.sqlite"), "utf8"), "database");
  assert.equal(await readFile(join(destination, "repo-board.sqlite-journal"), "utf8"), "journal");
  assert.equal(await readFile(join(destination, "auth", "github", "encryption.key"), "utf8"), "key");
  assert.equal(await readFile(join(source, "repo-board.sqlite"), "utf8"), "database");
});

test("admite la clave antigua y no sobrescribe una importación existente", async (t) => {
  const { source, destination } = await fixture(t);
  await mkdir(source, { recursive: true });
  await writeFile(join(source, "repo-board.sqlite"), "original");
  await writeFile(join(source, "encryption.key"), "legacy");
  assert.equal(await importData(source, destination), true);
  await writeFile(join(source, "repo-board.sqlite"), "changed");
  assert.equal(await importData(source, destination), false);
  assert.equal(await readFile(join(destination, "repo-board.sqlite"), "utf8"), "original");
  assert.equal(await readFile(join(destination, "auth", "github", "encryption.key"), "utf8"), "legacy");
});

test("rechaza una base sin clave y permite reintentar la importación", async (t) => {
  const { source, destination } = await fixture(t);
  await mkdir(source, { recursive: true });
  await writeFile(join(source, "repo-board.sqlite"), "database");
  await assert.rejects(importData(source, destination), /falta su clave/);
  await writeFile(join(source, "encryption.key"), "key");
  assert.equal(await importData(source, destination), true);
});

test("una instalación sin base existente comienza sin importar datos", async (t) => {
  const { source, destination } = await fixture(t);
  assert.equal(await importData(source, destination), false);
});

test("el primer inicio permite reintentar una carpeta inválida e importar la elegida", async (t) => {
  const { source, destination } = await fixture(t);
  await mkdir(source, { recursive: true });
  await writeFile(join(source, "repo-board.sqlite"), "database");
  await writeFile(join(source, "encryption.key"), "key");
  const selections = [join(source, "missing"), source];
  const errors = [];
  const dialog = {
    showMessageBox: async () => ({ response: 0 }),
    showOpenDialog: async () => ({ canceled: false, filePaths: [selections.shift()] }),
    showErrorBox: (_title, message) => errors.push(message),
  };
  assert.equal(await selectInitialData(dialog, destination), true);
  assert.equal(errors.length, 1);
  assert.equal(await readFile(join(destination, "repo-board.sqlite"), "utf8"), "database");
  assert.equal(await readFile(join(source, "repo-board.sqlite"), "utf8"), "database");
  assert.equal(await selectInitialData({ showMessageBox: () => { throw new Error("No debe preguntar de nuevo"); } }, destination), true);
});

test("cancelar no crea datos y empezar vacío no importa nada", async (t) => {
  const { destination } = await fixture(t);
  assert.equal(await selectInitialData({ showMessageBox: async () => ({ response: 2 }) }, destination), false);
  assert.equal(await selectInitialData({ showMessageBox: async () => ({ response: 1 }) }, destination), true);
  await assert.rejects(readFile(join(destination, "repo-board.sqlite")), { code: "ENOENT" });
});
