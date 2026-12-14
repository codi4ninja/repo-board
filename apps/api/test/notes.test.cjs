const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");

test("las notas se guardan por espacio, protegen cambios y conservan Markdown", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "repo-board-notes-test-"));
  const legacyDatabase = new Database(join(dataDir, "repo-board.sqlite"));
  legacyDatabase.exec(`CREATE TABLE spaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL
  );
  INSERT INTO spaces (id, name, created_at) VALUES (1, 'Legacy', '2026-01-01');
  CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', markdown TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo', created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    status_changed_at TEXT NOT NULL, hidden INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1
  );
  INSERT INTO notes (space_id, title, created_at, updated_at, status_changed_at) VALUES
    (1, 'Later', '2026-01-02', '2026-01-02', '2026-01-02'),
    (1, 'Earlier', '2026-01-01', '2026-01-01', '2026-01-01')`);
  legacyDatabase.close();
  const api = spawn(process.execPath, [resolve(__dirname, "../dist/index.js")], {
    env: { ...process.env, DATA_DIR: dataDir, API_HOST: "127.0.0.1", API_PORT: "0", GITHUB_TOKEN: "", REPO_BOARD_STATIC_DIR: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (api.exitCode === null && api.signalCode === null) {
      api.kill();
      await once(api, "exit");
    }
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = await new Promise((resolveUrl, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("La API de prueba no arrancó.")), 15000);
    api.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/Server listening at (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); resolveUrl(match[1]); }
    });
    api.once("error", (error) => { clearTimeout(timer); reject(error); });
    api.once("exit", (code) => { clearTimeout(timer); reject(new Error(`La API de prueba terminó: ${code}`)); });
  });
  async function request(path, method = "GET", body) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { Origin: base, "X-Repo-Board": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  assert.deepEqual((await request("/api/spaces/1/notes")).body.map((note) => note.title), ["Earlier", "Later"]);
  const a = (await request("/api/spaces", "POST", { name: "A" })).body;
  const b = (await request("/api/spaces", "POST", { name: "B" })).body;
  const path = `/api/spaces/${a.id}/notes`;
  const markdown = "# Título\n\n**negrita**\n\n```ts\nconst x = 1;\n```";
  const created = await request(path, "POST", { title: " Nota ", description: "Resumen", markdown });
  assert.equal(created.status, 201);
  assert.equal(created.body.title, "Nota");
  assert.equal(created.body.status, "todo");
  assert.equal(created.body.markdown, markdown);
  assert.equal((await request(path, "POST", { title: " ", description: "", markdown: "" })).status, 400);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: 1, hidden: true })).status, 400);
  assert.equal((await request(`/api/spaces/${b.id}/notes/${created.body.id}`, "PATCH", { revision: 1, status: "done" })).status, 404);
  const done = await request(`${path}/${created.body.id}`, "PATCH", { revision: 1, status: "done" });
  assert.equal(done.body.status, "done");
  assert.equal(done.body.revision, 2);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: 1, title: "Desfasada" })).status, 409);
  assert.equal((await request(`${path}/hide-finished`, "POST")).body.updated, 1);
  const hidden = (await request(path)).body[0];
  assert.equal(hidden.hidden, true);
  assert.equal(hidden.markdown, markdown);
  assert.equal((await request(`${path}/${created.body.id}?revision=2`, "DELETE")).status, 409);
  const shown = await request(`${path}/${created.body.id}`, "PATCH", { revision: hidden.revision, hidden: false });
  assert.equal(shown.body.hidden, false);
  assert.equal(shown.body.autoHideSuppressed, true);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: hidden.revision, hidden: true })).status, 409);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: shown.body.revision, hidden: "true" })).status, 400);
  const restored = await request(`${path}/${created.body.id}`, "PATCH", { revision: shown.body.revision, status: "progress" });
  assert.equal(restored.body.hidden, false);
  assert.equal(restored.body.autoHideSuppressed, false);
  assert.equal(restored.body.markdown, markdown);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: restored.body.revision, hidden: true })).status, 400);
  assert.equal((await request(`${path}/${created.body.id}`, "PATCH", { revision: restored.body.revision, hidden: false })).status, 400);
  const discarded = await request(`${path}/${created.body.id}`, "PATCH", { revision: restored.body.revision, status: "discard", hidden: true });
  assert.equal(discarded.body.hidden, true);
  const discardedShown = await request(`${path}/${created.body.id}`, "PATCH", { revision: discarded.body.revision, hidden: false });
  assert.equal(discardedShown.body.hidden, false);
  assert.equal((await request(path)).body.length, 1);
  assert.deepEqual((await request(`/api/spaces/${b.id}/notes`)).body, []);
  assert.equal((await request(`${path}/${created.body.id}?revision=${discardedShown.body.revision}`, "DELETE")).status, 200);
  assert.deepEqual((await request(path)).body, []);
  const bulkFirst = (await request(path, "POST", { title: "Lote 1", description: "", markdown: "" })).body;
  const bulkSecond = (await request(path, "POST", { title: "Lote 2", description: "", markdown: "" })).body;
  const otherSpace = (await request(`/api/spaces/${b.id}/notes`, "POST", { title: "Otro espacio", description: "", markdown: "" })).body;
  const selected = [bulkFirst, bulkSecond].map(({ id, revision }) => ({ id, revision }));
  assert.equal((await request(`${path}/delete-selected`, "POST", { notes: [] })).status, 400);
  assert.equal((await request(`${path}/delete-selected`, "POST", { notes: [selected[0], selected[0]] })).status, 400);
  assert.equal((await request(`${path}/delete-selected`, "POST", { notes: [selected[0], { id: otherSpace.id, revision: otherSpace.revision }] })).status, 404);
  assert.equal((await request(`${path}/delete-selected`, "POST", { notes: [selected[0], { ...selected[1], revision: selected[1].revision + 1 }] })).status, 409);
  assert.deepEqual((await request(path)).body.map((note) => note.id), [bulkFirst.id, bulkSecond.id]);
  assert.deepEqual((await request(`${path}/delete-selected`, "POST", { notes: selected })).body, { deleted: 2 });
  assert.deepEqual((await request(path)).body, []);
  assert.equal((await request(`/api/spaces/${b.id}/notes`)).body[0].id, otherSpace.id);
  const first = (await request(path, "POST", { title: "Primera", description: "", markdown: "" })).body;
  const second = (await request(path, "POST", { title: "Segunda", description: "", markdown: "" })).body;
  const third = (await request(path, "POST", { title: "Tercera", description: "", markdown: "" })).body;
  assert.deepEqual((await request(path)).body.filter((note) => note.status === "todo").map((note) => note.id), [first.id, second.id, third.id]);
  const moved = await request(`${path}/${third.id}/move`, "POST", { revision: third.revision, status: "todo", beforeId: first.id });
  assert.equal(moved.status, 200);
  assert.deepEqual((await request(path)).body.filter((note) => note.status === "todo").map((note) => note.id), [third.id, first.id, second.id]);
  assert.equal((await request(`${path}/${third.id}/move`, "POST", { revision: third.revision, status: "todo", beforeId: null })).status, 409);
  assert.equal((await request(`${path}/${first.id}/move`, "POST", { revision: first.revision, status: "done", beforeId: second.id })).status, 409);
  const finished = await request(`${path}/${first.id}/move`, "POST", { revision: first.revision, status: "done", beforeId: null });
  assert.equal(finished.body.status, "done");
  const priority = await request(`${path}/${second.id}/move`, "POST", { revision: second.revision, status: "done", beforeId: first.id });
  assert.equal(priority.status, 200);
  const ordered = (await request(path)).body;
  assert.deepEqual(ordered.filter((note) => note.status === "done").map((note) => note.id), [second.id, first.id]);
  for (const note of ordered) assert.equal((await request(`${path}/${note.id}?revision=${note.revision}`, "DELETE")).status, 200);
  const alpha = (await request(path, "POST", { title: "Antigua", description: "", markdown: "", status: "done" })).body;
  const beta = (await request(path, "POST", { title: "Intermedia", description: "", markdown: "", status: "done" })).body;
  const gamma = (await request(path, "POST", { title: "Reciente", description: "", markdown: "", status: "done" })).body;
  const writer = new Database(join(dataDir, "repo-board.sqlite"));
  const setDate = writer.prepare("UPDATE notes SET created_at = ? WHERE id = ?");
  setDate.run("2026-01-01T00:00:00.000Z", alpha.id);
  setDate.run("2026-01-02T00:00:00.000Z", beta.id);
  setDate.run("2026-01-03T00:00:00.000Z", gamma.id);
  const prioritized = await request(`${path}/${gamma.id}/move`, "POST", { revision: gamma.revision, status: "done", beforeId: alpha.id });
  assert.deepEqual((await request(path)).body.map((note) => note.id), [gamma.id, alpha.id, beta.id]);
  const manuallyHidden = await request(`${path}/${gamma.id}`, "PATCH", { revision: prioritized.body.revision, hidden: true });
  assert.deepEqual((await request(path)).body.map((note) => note.id), [alpha.id, beta.id, gamma.id]);
  const manuallyShown = await request(`${path}/${gamma.id}`, "PATCH", { revision: manuallyHidden.body.revision, hidden: false });
  assert.deepEqual((await request(path)).body.map((note) => note.id), [alpha.id, beta.id, gamma.id]);
  const prioritizedAgain = await request(`${path}/${gamma.id}/move`, "POST", { revision: manuallyShown.body.revision, status: "done", beforeId: alpha.id });
  writer.prepare("UPDATE notes SET status_changed_at = ?, auto_hide_suppressed = 0 WHERE id = ?").run("2000-01-01T00:00:00.000Z", gamma.id);
  const autoHidden = (await request(path)).body;
  assert.deepEqual(autoHidden.map((note) => note.id), [alpha.id, beta.id, gamma.id]);
  assert.equal(autoHidden[2].hidden, true);
  assert.equal(autoHidden[2].revision, prioritizedAgain.body.revision + 1);
  assert.equal((await request(path)).body[2].revision, autoHidden[2].revision);
  const autoShown = await request(`${path}/${gamma.id}`, "PATCH", { revision: autoHidden[2].revision, hidden: false });
  assert.equal(autoShown.body.autoHideSuppressed, true);
  assert.deepEqual((await request(path)).body.map((note) => note.id), [alpha.id, beta.id, gamma.id]);
  await request(`${path}/${gamma.id}/move`, "POST", { revision: autoShown.body.revision, status: "done", beforeId: alpha.id });
  await request(`${path}/${beta.id}`, "PATCH", { revision: beta.revision, hidden: true });
  assert.deepEqual((await request(path)).body.map((note) => note.id), [beta.id, gamma.id, alpha.id]);
  assert.equal((await request(`${path}/hide-finished`, "POST")).body.updated, 2);
  const finalNotes = (await request(path)).body;
  assert.deepEqual(finalNotes.map((note) => note.id), [alpha.id, beta.id, gamma.id]);
  assert.deepEqual(writer.prepare("SELECT id FROM notes WHERE space_id = ? AND status = 'done' ORDER BY position").all(a.id).map((row) => row.id), [alpha.id, beta.id, gamma.id]);
  for (const note of finalNotes) assert.equal((await request(`${path}/${note.id}?revision=${note.revision}`, "DELETE")).status, 200);
  writer.close();
  await request(path, "POST", { title: "Persistente", description: "", markdown: "# guardado" });
  assert.equal((await request(`${path}/hide-finished`, "POST")).body.updated, 0);
  const database = new Database(join(dataDir, "repo-board.sqlite"), { readonly: true });
  assert.equal(database.prepare("SELECT markdown FROM notes WHERE space_id = ?").get(a.id).markdown, "# guardado");
  assert.equal((await request(`/api/spaces/${a.id}`, "DELETE")).status, 200);
  assert.equal(database.prepare("SELECT COUNT(*) AS count FROM notes WHERE space_id = ?").get(a.id).count, 0);
  database.close();
});
