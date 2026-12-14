const assert = require("node:assert/strict");
const { mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const vm = require("node:vm");
const { applyInstallerLanguage } = require("../install-language.cjs");

test("el idioma del instalador sustituye el guardado una sola vez", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "repo-board-language-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "repo-board-install-language");
  const values = new Map([["repo-board-language", "es"]]);
  const localStorage = { setItem: (key, value) => values.set(key, value) };
  const loads = [];
  const window = {
    webContents: { executeJavaScript: async (script) => vm.runInNewContext(script, { localStorage }) },
    loadURL: async (url) => loads.push(url),
  };
  for (const [code, language] of [
    ["1027", "ca"], ["1069", "eu"], ["1110", "gl"], ["3082", "es"], ["1033", "en"],
    ["1036", "fr"], ["2070", "pt"], ["1040", "it"], ["1031", "de"],
  ]) {
    await writeFile(file, code);
    await applyInstallerLanguage(window, "http://127.0.0.1:5173", file);
    assert.equal(values.get("repo-board-language"), language);
    await assert.rejects(readFile(file), { code: "ENOENT" });
    values.set("repo-board-language", "it");
    const previousLoads = loads.length;
    await applyInstallerLanguage(window, "http://127.0.0.1:5173", file);
    assert.equal(values.get("repo-board-language"), "it");
    assert.equal(loads.length, previousLoads);
  }
  assert.equal(loads.length, 9);
});

test("los errores conservan el idioma pendiente para reintentarlo", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "repo-board-language-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const file = join(directory, "repo-board-install-language");
  const window = {
    webContents: { executeJavaScript: async () => {} },
    loadURL: async () => { throw new Error("No se pudo recargar"); },
  };
  await writeFile(file, "1036");
  await assert.rejects(applyInstallerLanguage(window, "http://127.0.0.1:5173", file), /No se pudo recargar/);
  assert.equal(await readFile(file, "utf8"), "1036");
  await writeFile(file, "9999");
  await assert.rejects(applyInstallerLanguage(window, "http://127.0.0.1:5173", file), /Idioma del instalador no válido/);
  assert.equal(await readFile(file, "utf8"), "9999");
});
