const { readFile, unlink } = require("node:fs/promises");

const languages = {
  1027: "ca",
  1069: "eu",
  1110: "gl",
  3082: "es",
  1033: "en",
  1036: "fr",
  2070: "pt",
  1040: "it",
  1031: "de",
};

async function applyInstallerLanguage(window, origin, file) {
  let code;
  try {
    code = (await readFile(file, "utf8")).trim();
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  const language = Object.hasOwn(languages, code) ? languages[code] : undefined;
  if (!language) throw new Error(`Idioma del instalador no válido: ${code}.`);
  await window.webContents.executeJavaScript(
    `localStorage.setItem("repo-board-language", ${JSON.stringify(language)});`,
  );
  await window.loadURL(origin);
  await unlink(file);
}

module.exports = { applyInstallerLanguage };
