const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

test("cuentas y repositorios de ambos proveedores funcionan de forma independiente", async (t) => {
  const dataDir = await mkdtemp(join(tmpdir(), "repo-board-multi-"));
  const child = spawn(process.execPath, ["--require", resolve(__dirname, "mock-providers.cjs"), resolve(__dirname, "../dist/index.js")], {
    env: { ...process.env, DATA_DIR: dataDir, API_HOST: "127.0.0.1", API_PORT: "0", GITHUB_TOKEN: "", REPO_BOARD_STATIC_DIR: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) { child.kill(); await once(child, "exit"); }
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = await new Promise((resolveUrl, reject) => {
    let output = "";
    const timer = setTimeout(() => reject(new Error("La API de prueba no arrancó.")), 15000);
    child.stdout.on("data", (chunk) => {
      output += chunk.toString();
      const match = output.match(/Server listening at (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) { clearTimeout(timer); resolveUrl(match[1]); }
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`La API terminó: ${code}`)); });
  });
  async function request(path, method = "GET", body) {
    const response = await fetch(`${base}${path}`, {
      method, headers: { Origin: base, "X-Repo-Board": "1", ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, body: await response.json() };
  }
  async function account(provider, label, token) {
    const result = await request("/api/accounts", "POST", { provider, label, token });
    assert.equal(result.status, 201);
    assert.equal(result.body.token, undefined);
    return result.body;
  }
  const personal = await account("github", "Personal", "personal-token");
  const work = await account("github", "Trabajo", "work-token");
  const bitbucket = await account("bitbucket", "Cliente", "bitbucket-token");
  const basicInput = { provider: "bitbucket", label: "Basic", token: "test-token_with=suffix", email: "demo@example.org" };
  const basic = await request("/api/accounts", "POST", basicInput);
  assert.equal(basic.status, 201);
  assert.equal(basic.body.email, undefined);
  assert.equal(basic.body.token, undefined);
  const catalog = await request(`/api/catalog?accountId=${basic.body.id}`);
  assert.equal(catalog.status, 200);
  assert.equal(catalog.body.repositories[0].full_name, "team/repo");
  assert.equal((await request("/api/accounts", "POST", { ...basicInput, email: "other@example.org" })).status, 401);
  assert.equal((await request(`/api/accounts/${basic.body.id}`, "DELETE")).status, 200);
  assert.deepEqual((await request(`/api/accounts/${work.id}/details`)).body, {
    login: "work", expiresAt: "2027-05-10T12:00:00.000Z",
  });
  assert.deepEqual((await request(`/api/accounts/${bitbucket.id}/details`)).body, {
    login: null, expiresAt: null,
  });
  assert.equal((await request("/api/accounts/999/details")).status, 404);
  assert.equal((await request("/api/auth")).body.connected, true);
  const space = (await request("/api/spaces", "POST", { name: "Mixto" })).body;
  const repos = `/api/spaces/${space.id}/repos`;
  assert.equal((await request(repos, "POST", { owner: "team", name: "repo", accountId: personal.id })).status, 201);
  assert.equal((await request(repos, "POST", { owner: "team", name: "repo", accountId: bitbucket.id })).status, 201);
  const saved = (await request(repos)).body;
  assert.equal(saved.length, 2);
  const ghRepo = saved.find((repo) => repo.provider === "github");
  const bbRepo = saved.find((repo) => repo.provider === "bitbucket");
  assert.equal(ghRepo.snapshot.remoteId, "github-id");
  assert.equal(bbRepo.snapshot.remoteId, "{bitbucket-id}");
  assert.equal(bbRepo.snapshot.protectionAvailable, false);
  assert.equal((await request(`${repos}/${bbRepo.id}/branches?name=old`, "DELETE")).status, 403);
  assert.equal((await request(`${repos}/${ghRepo.id}`, "PATCH", { accountId: work.id })).status, 200);
  assert.equal((await request("/api/accounts/" + work.id, "DELETE")).status, 409);
  assert.equal((await request("/api/accounts/" + personal.id, "DELETE")).status, 200);
  const sources = `/api/spaces/${space.id}/data-sources`;
  const source = await request(sources, "POST", { name: "Datos", address: "https://bitbucket.org/team/repo/src/main/data.csv" });
  assert.equal(source.status, 201);
  assert.equal(source.body.accountId, bitbucket.id);
  assert.equal((await request(`${sources}/${source.body.id}/data`)).body.rows[0][0], "one");
  assert.equal((await request(`${sources}/${source.body.id}/doc`)).body.markdown, "# Data");
  assert.equal((await request("/api/accounts/" + bitbucket.id, "DELETE")).status, 409);
});
