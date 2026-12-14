import assert from "node:assert/strict";
import { test } from "node:test";
import { isHidden, sortNotes, visibleNotes } from "../src/notes-model.ts";

const now = Date.parse("2026-12-10T12:00:00Z");
const note = {
  id: 1, spaceId: 1, title: "Revisión", description: "Resumen", markdown: "# Contenido único",
  status: "done", createdAt: "2026-12-01T12:00:00Z", updatedAt: "2026-12-03T12:00:00Z",
  statusChangedAt: "2026-12-03T12:00:00Z", hidden: false, autoHideSuppressed: false, revision: 1,
};

test("oculta notas terminadas a los siete días y respeta los cambios manuales de visibilidad", () => {
  assert.equal(isHidden(note, now - 1), false);
  assert.equal(isHidden(note, now), true);
  assert.equal(isHidden({ ...note, status: "discard", hidden: true }, now - 7 * 86400_000), true);
  assert.equal(isHidden({ ...note, status: "progress", hidden: false }, now), false);
  assert.equal(isHidden({ ...note, status: "progress", hidden: true }, now), false);
  assert.equal(isHidden({ ...note, status: "todo", hidden: true }, now), false);
  assert.equal(isHidden({ ...note, autoHideSuppressed: true }, now), false);
  assert.equal(isHidden({ ...note, hidden: true, autoHideSuppressed: true }, now), true);
});

test("la búsqueda encuentra contenido oculto y respeta el interruptor sin búsqueda", () => {
  assert.deepEqual(visibleNotes([note], "", false, now), []);
  assert.deepEqual(visibleNotes([note], "", true, now), [note]);
  assert.deepEqual(visibleNotes([note], "REVISION", false, now), [note]);
  assert.deepEqual(visibleNotes([note], "unico", false, now), [note]);
  assert.deepEqual(visibleNotes([note], "resumen", false, now), [note]);
  assert.deepEqual(visibleNotes([note], "inexistente", true, now), []);
  const active = { ...note, status: "progress", hidden: true };
  assert.deepEqual(visibleNotes([active], "", false, now), [active]);
});

test("ordena por fecha, estado o título en ambos sentidos sin alterar el orden original", () => {
  const notes = [
    { ...note, id: 1, title: "Zeta", status: "todo", createdAt: "2026-01-02T00:00:00Z" },
    { ...note, id: 2, title: "árbol", status: "done", createdAt: "2026-01-01T00:00:00Z" },
    { ...note, id: 3, title: "Beta", status: "progress", createdAt: "2026-01-04T00:00:00Z" },
    { ...note, id: 4, title: "Número 10", status: "discard", createdAt: "2026-01-03T00:00:00Z" },
    { ...note, id: 5, title: "Número 2", status: "progress", createdAt: "2026-01-04T00:00:00Z" },
  ];
  const ids = (field, direction) => sortNotes(notes, field, direction, "es").map((item) => item.id);
  assert.deepEqual(ids("date", "asc"), [2, 1, 4, 3, 5]);
  assert.deepEqual(ids("date", "desc"), [3, 5, 4, 1, 2]);
  assert.deepEqual(ids("status", "asc"), [1, 3, 5, 2, 4]);
  assert.deepEqual(ids("status", "desc"), [4, 2, 3, 5, 1]);
  assert.deepEqual(ids("title", "asc"), [2, 3, 5, 4, 1]);
  assert.deepEqual(ids("title", "desc"), [1, 4, 5, 3, 2]);
  assert.deepEqual(notes.map((item) => item.id), [1, 2, 3, 4, 5]);
});

test("ordena por el instante de creación incluso con zonas horarias distintas", () => {
  const notes = [
    { ...note, id: 1, createdAt: "2026-01-01T09:00:00Z" },
    { ...note, id: 2, createdAt: "2026-01-01T10:00:00+02:00" },
  ];
  assert.deepEqual(sortNotes(notes, "date", "desc", "es").map((item) => item.id), [1, 2]);
});
