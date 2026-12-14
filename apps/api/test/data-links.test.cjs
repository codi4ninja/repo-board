const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { createServer } = require("node:http");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");

test("admite Markdown web y conserva enlaces y fuentes existentes", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "repo-board-links-test-"));
  const markdownServer = createServer((request, response) => {
    if (request.url?.startsWith("/guia.md")) {
      response.writeHead(200, { "Content-Type": "text/markdown" });
      response.end("# Guía\n\nTexto **importante**");
    } else {
      response.writeHead(404);
      response.end();
    }
  });
  markdownServer.listen(0, "127.0.0.1");
  await once(markdownServer, "listening");
  const markdownUrl = `http://127.0.0.1:${markdownServer.address().port}/guia.md?version=1`;
  const api = spawn(process.execPath, [resolve(__dirname, "../dist/index.js")], {
    env: { ...process.env, DATA_DIR: dataDir, API_HOST: "127.0.0.1", API_PORT: "0", GITHUB_TOKEN: "", REPO_BOARD_STATIC_DIR: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (api.exitCode === null && api.signalCode === null) {
      api.kill();
      await once(api, "exit");
    }
    await new Promise((resolveClose, reject) => markdownServer.close((error) => error ? reject(error) : resolveClose()));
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

  const space = await request("/api/spaces", "POST", { name: "Prueba" });
  assert.equal(space.status, 201);
  const sources = `/api/spaces/${space.body.id}/data-sources`;
  const database = new Database(join(dataDir, "repo-board.sqlite"));
  const legacy = database.prepare("INSERT INTO data_sources (space_id, name, kind, owner, repo, path, format, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .run(space.body.id, "Página anterior", "link", "", "", "https://example.com/", "link", new Date().toISOString());
  database.close();
  const markdown = await request(sources, "POST", { name: "Guía", type: "link", address: markdownUrl });
  assert.equal(markdown.status, 201);
  assert.equal(markdown.body.kind, "web");
  assert.equal(markdown.body.format, "md");
  assert.equal(markdown.body.autoRefresh, false);
  assert.equal(markdown.body.path, markdownUrl);
  assert.equal((await request(`${sources}/${markdown.body.id}/data`)).status, 400);
  assert.equal((await request(`${sources}/${markdown.body.id}/doc`)).body.markdown, "# Guía\n\nTexto **importante**");
  assert.equal((await request(`${sources}/${legacy.lastInsertRowid}/doc`)).status, 400);

  for (const address of ["javascript:alert(1)", "file:///C:/test.md", "https://usuario:clave@example.com/test.md", "no-es-una-url", "https://example.com/pagina", `${markdownUrl.replace("guia.md", "ausente.md")}`]) {
    assert.equal((await request(sources, "POST", { name: "Inválida", type: "link", address })).status, 422);
  }
  const file = await request(sources, "POST", {
    name: "Archivo",
    address: resolve(__dirname, "../../../ejemplos/ejemplo-ventas.csv"),
  });
  assert.equal(file.status, 201);
  assert.equal(file.body.format, "csv");
  assert.equal((await request(`${sources}/${file.body.id}/data`)).status, 200);
  const saved = await request(sources);
  assert.deepEqual(saved.body.map((source) => source.name), ["Página anterior", "Guía", "Archivo"]);
  assert.equal(saved.body[0].path, "https://example.com/");
  assert.equal(saved.body[1].path, markdownUrl);
  assert.equal((await request(`${sources}/reorder`, "POST", { ids: [file.body.id, markdown.body.id, Number(legacy.lastInsertRowid)] })).status, 200);
  assert.equal((await request(`${sources}/${markdown.body.id}`, "PATCH", { name: "Guía editada" })).body.name, "Guía editada");
  assert.deepEqual((await request(sources)).body.map((source) => source.name), ["Archivo", "Guía editada", "Página anterior"]);
  assert.equal((await request(`${sources}/${markdown.body.id}`, "DELETE")).status, 200);
  assert.deepEqual((await request(sources)).body.map((source) => source.name), ["Archivo", "Página anterior"]);
});
