import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { noteFilename, notesExport } from "../src/notes-export.ts";

const note = {
  id: 1, spaceId: 1, title: "Revisión / #1", description: "Resumen\n*Importante*",
  markdown: "## Contenido\n\n**Hola**", status: "done",
  createdAt: "2026-12-01T12:00:00Z", updatedAt: "2026-12-03T12:00:00Z",
  statusChangedAt: "2026-12-03T12:00:00Z", hidden: false, autoHideSuppressed: false, revision: 1,
};

test("exporta una nota como Markdown con título, descripción, contenido y metadatos", () => {
  const file = notesExport([note]);
  assert.equal(file.filename, "Revisión   #1-1.md");
  assert.equal(file.type, "text/markdown;charset=utf-8");
  assert.equal(strFromU8(file.data), [
    "---", 'status: "done"', 'created: "2026-12-01T12:00:00Z"',
    'updated: "2026-12-03T12:00:00Z"', "---", "", "# Revisión / \\#1",
    "", "> Resumen", "> \\*Importante\\*", "", "## Contenido", "", "**Hola**", "",
  ].join("\n"));
});

test("exporta un ZIP con archivos independientes aun con títulos duplicados o peligrosos", () => {
  const other = { ...note, id: 2, markdown: "", description: "" };
  const third = { ...note, id: 3, title: "../\\:*", markdown: "Texto" };
  const file = notesExport([note, other, third]);
  assert.equal(file.filename, "notes.zip");
  assert.equal(file.type, "application/zip");
  const entries = unzipSync(file.data);
  assert.deepEqual(Object.keys(entries).sort(), [noteFilename(note), noteFilename(other), noteFilename(third)].sort());
  assert.match(strFromU8(entries[noteFilename(note)]), /\*\*Hola\*\*/);
  assert.doesNotMatch(strFromU8(entries[noteFilename(other)]), /Resumen|Contenido/);
  assert.match(strFromU8(entries[noteFilename(third)]), /Texto/);
  assert.ok(Object.keys(entries).every((name) => !/[\\/]/.test(name)));
  assert.equal(noteFilename({ ...note, id: 4, title: "CON.txt" }), "_CON.txt-4.md");
  assert.equal(noteFilename({ ...note, id: 5, title: "../" }), "nota-5.md");
  assert.throws(() => notesExport([]));
});
