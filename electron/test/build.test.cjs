const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const { buildOptions, nsisChangelog } = require("../build.cjs");

const root = resolve(__dirname, "..", "..");

test("cada plataforma genera el formato y la carpeta correspondientes", () => {
  for (const [platform, folder, builder, target, nodeName] of [
    ["win32", "windows", "windows", "nsis", "node.exe"],
    ["darwin", "macos", "mac", "dmg", "node"],
    ["linux", "linux", "linux", "AppImage", "node"],
  ]) {
    const options = buildOptions(platform, "x64", "backend", "license");
    const [[selectedPlatform, targets]] = options.targets;
    assert.equal(selectedPlatform.name, builder);
    assert.deepEqual([...targets.values()], [[target]]);
    assert.equal(options.config.directories.output, join(root, "dist", folder));
    assert.equal(options.config.extraResources[3].to, nodeName);
  }
});

test("se rechazan plataformas y arquitecturas no admitidas", () => {
  assert.throws(() => buildOptions("freebsd", "x64", "backend", "license"), /no compatible/);
  assert.throws(() => buildOptions("win32", "arm64", "backend", "license"), /no compatible/);
  assert.doesNotThrow(() => buildOptions("darwin", "arm64", "backend", "license"));
  assert.doesNotThrow(() => buildOptions("linux", "arm64", "backend", "license"));
});

test("la licencia y el aviso de copyright se incluyen en cada paquete", () => {
  for (const platform of ["win32", "darwin", "linux"]) {
    const { config } = buildOptions(platform, "x64", "backend", "license");
    for (const name of ["LICENSE", "COPYRIGHT"]) {
      assert.ok(config.extraResources.some((resource) =>
        resource.from === join(root, name) && resource.to === name));
    }
  }
});

test("el origen de actualizaciones es GitHub y el empaquetado no publica nada", () => {
  const { config } = buildOptions("win32", "x64", "backend", "license");
  assert.deepEqual(config.publish, { provider: "github", owner: "codi4ninja", repo: "repo-board" });
  assert.ok(config.files.includes("updater.cjs"));
  const script = readFileSync(config.nsis.include, "utf8");
  assert.match(script, /\$\{ifNot\} \$\{isUpdated\}[\s\S]*repo-board-install-language/);
});

test("el historial de cambios se incluye en el paquete", () => {
  const { config } = buildOptions("win32", "x64", "backend", "license");
  assert.ok(config.extraResources.some((resource) =>
    resource.from === join(root, "CHANGELOG.md") && resource.to === "CHANGELOG.md"));
  const script = readFileSync(config.nsis.include, "utf8");
  assert.match(script, /!insertmacro MUI_PAGE_LICENSE "\$%REPO_BOARD_NSIS_CHANGELOG%"/);
  const text = "Búsqueda y aplicación";
  const encoded = nsisChangelog(text);
  assert.deepEqual([...encoded.subarray(0, 2)], [0xff, 0xfe]);
  assert.equal(encoded.subarray(2).toString("utf16le"), text);
});

test("el instalador permite elegir los idiomas de la interfaz", () => {
  const { config } = buildOptions("win32", "x64", "backend", "license");
  assert.equal(config.nsis.artifactName, "Repo-Board-Setup-${version}.${ext}");
  assert.equal(config.nsis.displayLanguageSelector, true);
  assert.deepEqual(config.nsis.installerLanguages, ["ca_ES", "eu_ES", "gl_ES", "es_ES", "en_US", "fr_FR", "pt_PT", "it_IT", "de_DE"]);
  assert.equal(config.nsis.include, join(root, "electron", "installer.nsh"));
  assert.ok(config.files.includes("install-language.cjs"));
  const names = { ca_ES: "Catalan", eu_ES: "Basque", gl_ES: "Galician", es_ES: "SpanishInternational", en_US: "English", fr_FR: "French", pt_PT: "Portuguese", it_IT: "Italian", de_DE: "German" };
  const script = readFileSync(config.nsis.include, "utf8");
  assert.deepEqual([...script.matchAll(/!insertmacro MUI_LANGUAGE "([^"]+)"/g)].map((match) => match[1]),
    config.nsis.installerLanguages.map((language) => names[language]));
});
