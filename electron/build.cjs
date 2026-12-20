const { execFileSync } = require("node:child_process");
const { existsSync } = require("node:fs");
const { copyFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { dirname, join, resolve } = require("node:path");
const { build, Platform, Arch } = require("electron-builder");

const root = resolve(__dirname, "..");

function nsisChangelog(text) {
  return Buffer.from(`\uFEFF${text}`, "utf16le");
}

function buildOptions(platform, arch, backend, nodeLicense) {
  const platforms = {
    win32: { folder: "windows", target: "nsis", builder: Platform.WINDOWS },
    darwin: { folder: "macos", target: "dmg", builder: Platform.MAC },
    linux: { folder: "linux", target: "AppImage", builder: Platform.LINUX },
  };
  const selected = platforms[platform];
  if (!selected || !["x64", "arm64"].includes(arch) || (platform === "win32" && arch !== "x64")) {
    throw new Error(`Plataforma o arquitectura no compatible: ${platform}/${arch}.`);
  }
  const nodeName = platform === "win32" ? "node.exe" : "node";
  return {
    projectDir: __dirname,
    targets: selected.builder.createTarget(selected.target, arch === "x64" ? Arch.x64 : Arch.arm64),
    config: {
      appId: "ninja.codi.repoboard",
      productName: "Repo Board",
      electronVersion: require("electron/package.json").version,
      directories: { output: join(root, "dist", selected.folder) },
      files: ["main.cjs", "migration.cjs", "install-language.cjs", "updater.cjs", "icon.png", "icon-alert.png", "package.json"],
      extraResources: [
        { from: backend, to: "backend", filter: ["apps/api/dist/**/*", "apps/api/node_modules/**/*", "apps/api/package.json", "electron/api.cjs"] },
        { from: join(backend, "node_modules"), to: "backend/node_modules", filter: ["**/*", "!@repo-board/**/*"] },
        { from: join(root, "apps", "web", "dist"), to: "web" },
        { from: process.execPath, to: nodeName },
        { from: nodeLicense, to: "node-LICENSE" },
        { from: join(root, "CHANGELOG.md"), to: "CHANGELOG.md" },
        { from: join(root, "LICENSE"), to: "LICENSE" },
        { from: join(root, "COPYRIGHT"), to: "COPYRIGHT" },
      ],
      npmRebuild: false,
      publish: { provider: "github", owner: "codi4ninja", repo: "repo-board" },
      win: { icon: join(__dirname, "icon.ico"), signExecutable: false },
      nsis: {
        oneClick: false,
        perMachine: false,
        allowToChangeInstallationDirectory: true,
        deleteAppDataOnUninstall: false,
        displayLanguageSelector: true,
        installerLanguages: ["ca_ES", "eu_ES", "gl_ES", "es_ES", "en_US", "fr_FR", "pt_PT", "it_IT", "de_DE"],
        include: join(__dirname, "installer.nsh"),
        artifactName: "Repo-Board-Setup-${version}.${ext}",
      },
      linux: { icon: join(__dirname, "icon.png"), category: "Utility", artifactName: "Repo-Board-${version}-${arch}.${ext}" },
    },
  };
}

async function main() {
  const target = process.argv[2];
  if (target !== process.platform) {
    throw new Error(`El paquete para ${target} debe generarse en esa plataforma, no en ${process.platform}.`);
  }
  buildOptions(target, process.arch, "", "");
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    throw new Error("La generación del instalador requiere Node.js 22.12 o posterior.");
  }
  const npm = process.env.npm_execpath;
  const nodeLicense = [
    process.env.NODE_LICENSE,
    join(dirname(process.execPath), "LICENSE"),
    join(dirname(process.execPath), "..", "LICENSE"),
  ].find((candidate) => candidate && existsSync(candidate));
  if (!npm || !existsSync(npm)) throw new Error("Ejecuta la generación del instalador mediante npm.");
  if (!nodeLicense) throw new Error("No se encontró la licencia de Node.js. Indica su ruta en NODE_LICENSE.");
  const staging = await mkdtemp(join(tmpdir(), "repo-board-package-"));
  const previousChangelog = process.env.REPO_BOARD_NSIS_CHANGELOG;
  try {
    const changelog = join(staging, "CHANGELOG.txt");
    await writeFile(changelog, nsisChangelog(await readFile(join(root, "CHANGELOG.md"), "utf8")));
    process.env.REPO_BOARD_NSIS_CHANGELOG = changelog;
    const backend = join(staging, "backend");
    for (const parts of [["apps", "api"], ["apps", "web"], ["electron"]]) await mkdir(join(backend, ...parts), { recursive: true });
    for (const parts of [["package.json"], ["package-lock.json"], ["apps", "api", "package.json"], ["apps", "web", "package.json"], ["electron", "package.json"], ["electron", "api.cjs"]]) {
      await copyFile(join(root, ...parts), join(backend, ...parts));
    }
    await cp(join(root, "apps", "api", "dist"), join(backend, "apps", "api", "dist"), { recursive: true });
    execFileSync(process.execPath, [npm, "ci", "--workspace", "@repo-board/api", "--omit=dev", "--no-audit", "--no-fund"], {
      cwd: backend, stdio: "inherit",
    });
    await build({ ...buildOptions(target, process.arch, backend, nodeLicense), publish: "never" });
  } finally {
    if (previousChangelog === undefined) delete process.env.REPO_BOARD_NSIS_CHANGELOG;
    else process.env.REPO_BOARD_NSIS_CHANGELOG = previousChangelog;
    await rm(staging, { recursive: true, force: true });
  }
}

if (require.main === module) {
  main().catch((error) => { console.error(error); process.exitCode = 1; });
}

module.exports = { buildOptions, nsisChangelog };
