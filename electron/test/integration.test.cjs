const assert = require("node:assert/strict");
const { fork } = require("node:child_process");
const { mkdtemp, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const root = resolve(__dirname, "..", "..");

function start(script, options) {
  const child = fork(join(root, "electron", script), [], { ...options, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  let output = "";
  child.stdout.on("data", (data) => { output += data; });
  child.stderr.on("data", (data) => { output += data; });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Tiempo de espera agotado: ${output}`)), 30_000);
    child.once("message", (message) => {
      clearTimeout(timer);
      if (message === "ready") resolve();
      else reject(new Error(`Respuesta inesperada: ${message}`));
    });
    child.once("error", (error) => { clearTimeout(timer); reject(error); });
    child.once("exit", (code) => { clearTimeout(timer); reject(new Error(`Proceso terminado (${code}): ${output}`)); });
  });
  return { child, ready };
}

test("API y web de escritorio arrancan, mantienen el mismo origen y se detienen al desconectarse", { timeout: 45_000 }, async (t) => {
  const data = await mkdtemp(join(tmpdir(), "repo-board-desktop-test-"));
  const children = [];
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        if (child.connected) child.disconnect();
        else child.kill();
        await exited;
      }
    }
    await rm(data, { recursive: true, force: true });
  });

  const api = start("api.cjs", {
    cwd: root,
    env: { ...process.env, DATA_DIR: data, API_HOST: "127.0.0.1", API_PORT: "3000", GITHUB_TOKEN: "" },
  });
  children.push(api.child);
  await api.ready;
  const web = start("web.cjs", { cwd: join(root, "apps", "web"), env: process.env });
  children.push(web.child);
  await web.ready;

  const origin = "http://127.0.0.1:5173";
  assert.equal((await fetch(origin)).status, 200);
  assert.deepEqual(await (await fetch(`${origin}/api/health`)).json(), { status: "ok" });
  const headers = { origin, "x-repo-board": "1" };
  assert.deepEqual(await (await fetch(`${origin}/api/auth`, { headers })).json(), { connected: false, source: null });
  assert.equal((await fetch(`${origin}/api/auth`, { headers: { ...headers, origin: "http://example.com" } })).status, 403);
});
