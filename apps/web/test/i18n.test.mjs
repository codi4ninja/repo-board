import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { getLanguage, isLanguage, LANGUAGES, localizeApiError, setLanguage, staleReason, t, tf } from "../src/i18n.ts";
import de from "../src/locale-de.ts";
import en from "../src/locale-en.ts";
import eu from "../src/locale-eu.ts";
import fr from "../src/locale-fr.ts";
import gl from "../src/locale-gl.ts";
import it from "../src/locale-it.ts";
import pt from "../src/locale-pt.ts";

const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
};
globalThis.document = { documentElement: { lang: "" } };

beforeEach(() => {
  storage.clear();
  document.documentElement.lang = "";
});

test("catalán por defecto y elección persistida", () => {
  assert.equal(getLanguage(), "ca");
  assert.equal(t("Cerrar"), "Tancar");
  storage.set("repo-board-language", "desconocido");
  assert.equal(getLanguage(), "ca");
  setLanguage("es");
  assert.equal(getLanguage(), "es");
  assert.equal(document.documentElement.lang, "es");
  assert.equal(t("Cerrar"), "Cerrar");
  setLanguage("ca");
  assert.equal(getLanguage(), "ca");
  assert.equal(document.documentElement.lang, "ca");
});

test("interpolación y motivos almacenados conservan los datos", () => {
  assert.equal(tf("Espacio «{name}» creado.", { name: "Cerrar {name}" }), "Espai «Cerrar {name}» creat.");
  assert.equal(staleReason("Sin PR durante 30 días"), "Sense PR durant 30 dies");
  assert.equal(staleReason("motivo externo"), "motivo externo");
  setLanguage("es");
  assert.equal(staleReason("Sin PR durante 30 días"), "Sin PR durante 30 días");
});

test("mensajes conocidos de API se localizan sin alterar errores externos", () => {
  assert.equal(localizeApiError("No se encontró la fuente."), "No s'ha trobat la font.");
  assert.equal(localizeApiError("El servidor web respondió con HTTP 503."), "El servidor web ha respost amb HTTP 503.");
  assert.equal(localizeApiError("External error"), "External error");
  setLanguage("es");
  assert.equal(localizeApiError("No se encontró la fuente."), "No se encontró la fuente.");
});

test("todos los idiomas se reconocen y persisten", () => {
  const expectedClose = {
    ca: "Tancar", eu: "Itxi", gl: "Pechar", es: "Cerrar", en: "Close",
    fr: "Fermer", pt: "Fechar", it: "Chiudi", de: "Schließen",
  };
  assert.deepEqual(LANGUAGES.map(({ code }) => code), Object.keys(expectedClose));
  assert.equal(isLanguage(null), false);
  assert.equal(isLanguage("unknown"), false);
  for (const { code } of LANGUAGES) {
    assert.equal(isLanguage(code), true);
    setLanguage(code);
    assert.equal(getLanguage(), code);
    assert.equal(document.documentElement.lang, code);
    assert.equal(t("Cerrar"), expectedClose[code]);
    assert.equal(staleReason("motivo externo"), "motivo externo");
  }
});

test("los catálogos conservan todos los parámetros", () => {
  for (const [language, catalog] of Object.entries({ en, fr, pt, it, de, gl, eu })) {
    for (const section of [catalog.messages, catalog.errors]) {
      for (const [key, value] of Object.entries(section)) {
        const parameters = (text) => (text.match(/\{\w+\}/g) ?? []).sort();
        assert.deepEqual(parameters(value), parameters(key), `${language}: ${key}`);
      }
    }
    setLanguage(language);
    assert.ok(tf("Espacio «{name}» creado.", { name: "Cerrar {name}" }).includes("Cerrar {name}"));
    assert.ok(staleReason("Sin PR durante 30 días").includes("30"));
    assert.notEqual(localizeApiError("No se encontró la fuente."), "No se encontró la fuente.");
    const githubHttp = localizeApiError("GitHub respondió con HTTP 503.");
    assert.ok(githubHttp.includes("GitHub") && githubHttp.includes("503"));
    const webHttp = localizeApiError("El servidor web respondió con HTTP 503.");
    assert.ok(webHttp.includes("503") && !webHttp.includes("GitHub"));
    assert.ok(localizeApiError("No se pudo leer el archivo local: C:\\datos.csv").includes("C:\\datos.csv"));
    assert.ok(localizeApiError("Límite de GitHub alcanzado. Reintento después de 12:34.").includes("12:34"));
    assert.ok(localizeApiError("No se encontró el repositorio owner/repo o el token no tiene acceso a él.").includes("owner/repo"));
    assert.equal(localizeApiError("External error"), "External error");
  }
});

test("las acciones de fuentes no se confunden con tipografía", () => {
  for (const [language, expected] of [["en", "source"], ["fr", "source"], ["de", "Quelle"]]) {
    setLanguage(language);
    assert.ok(tf("Editar la fuente {name}", { name: "datos" }).toLowerCase().includes(expected.toLowerCase()), language);
  }
});
