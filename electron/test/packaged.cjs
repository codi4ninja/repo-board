const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { access, mkdir, mkdtemp, rm } = require("node:fs/promises");
const { request } = require("node:http");
const { tmpdir } = require("node:os");
const { join, resolve } = require("node:path");
const { test } = require("node:test");

const root = resolve(__dirname, "..", "..");
const origin = "http://127.0.0.1:5173";

async function until(predicate, message) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(message);
}

test("la aplicación empaquetada arranca sin Node externo y sirve la API y la interfaz", { timeout: 90_000 }, async (t) => {
  const userData = await mkdtemp(join(tmpdir(), "repo-board-packaged-test-"));
  await mkdir(join(userData, "data"));
  const env = { ...process.env, GITHUB_TOKEN: "" };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
  env.Path = join(process.env.SystemRoot, "System32");
  const child = spawn(join(root, "dist", "windows", "win-unpacked", "Repo Board.exe"), [`--user-data-dir=${userData}`], {
    env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true,
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await exited;
    }
    await until(async () => {
      try { await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) }); return false; } catch { return true; }
    }, "La API empaquetada no se detuvo");
    await rm(userData, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  await until(async () => {
    if (child.exitCode !== null) throw new Error(`La aplicación terminó (${child.exitCode}): ${output}`);
    try { return (await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1000) })).ok; } catch { return false; }
  }, `La aplicación empaquetada no arrancó: ${output}`);
  await access(join(userData, "data", "repo-board.sqlite"));
  await access(join(root, "dist", "windows", "win-unpacked", "resources", "CHANGELOG.md"));
  await access(join(root, "dist", "windows", "win-unpacked", "resources", "LICENSE"));
  await access(join(root, "dist", "windows", "win-unpacked", "resources", "COPYRIGHT"));

  const html = await (await fetch(origin)).text();
  assert.match(html, /<div id="root">/);
  const asset = html.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(asset);
  assert.equal((await fetch(new URL(asset, origin))).status, 200);
  assert.equal((await fetch(`${origin}/.env`)).status, 404);
  const foreignHostStatus = await new Promise((resolve, reject) => {
    const req = request(origin, { headers: { host: "example.com" } }, (response) => {
      response.resume();
      resolve(response.statusCode);
    });
    req.on("error", reject);
    req.end();
  });
  assert.equal(foreignHostStatus, 403);
  assert.equal((await fetch(`${origin}/api/auth`)).status, 403);
  const headers = { origin, "x-repo-board": "1" };
  assert.deepEqual(await (await fetch(`${origin}/api/auth`, { headers })).json(), { connected: false, source: null });
  assert.deepEqual(await (await fetch(`${origin}/api/events/unread-count`, { headers })).json(), { count: 0 });
});
