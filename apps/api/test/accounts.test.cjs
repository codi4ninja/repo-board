const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");
const Database = require("better-sqlite3");

test("migra los datos y conserva separadas las cuentas y fuentes", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "repo-board-accounts-"));
  const old = new Database(join(dataDir, "repo-board.sqlite"));
  old.exec(`
    CREATE TABLE spaces (id INTEGER PRIMARY KEY, name TEXT UNIQUE NOT NULL, description TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL);
    INSERT INTO spaces VALUES (1, 'Equipo', '', '', '2026-01-01');
    CREATE TABLE repos (
      id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER REFERENCES spaces(id), owner TEXT NOT NULL, name TEXT NOT NULL,
      position INTEGER NOT NULL DEFAULT 0, stale_days INTEGER, muted INTEGER NOT NULL DEFAULT 0,
      collapsed INTEGER NOT NULL DEFAULT 0, collapsed_sections TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT 'manual',
      UNIQUE(space_id, owner, name)
    );
    INSERT INTO repos (id, space_id, owner, name, collapsed) VALUES (7, 1, 'equipo', 'repo', 1);
    CREATE TABLE snapshots (repo_id INTEGER PRIMARY KEY REFERENCES repos(id) ON DELETE CASCADE, data TEXT NOT NULL, fetched_at TEXT NOT NULL);
    INSERT INTO snapshots VALUES (7, '{"test":true}', '2026-01-01');
  `);
  old.close();
  process.env.DATA_DIR = dataDir;
  process.env.GITHUB_TOKEN = "";
  const originalFetch = global.fetch;
  const { sqlite } = await import("../dist/db.js");
  const { saveAuth } = await import("../dist/crypto.js");
  const { accountCredential, listAccounts, saveAccount, deleteAccount } = await import("../dist/accounts.js");
  const { locateSource, loadSourceText } = await import("../dist/datasource.js");
  t.after(() => {
    global.fetch = originalFetch;
    sqlite.close();
    rmSync(dataDir, { recursive: true, force: true });
  });
  assert.deepEqual(sqlite.pragma("foreign_key_check"), []);
  assert.deepEqual(sqlite.prepare("SELECT id, provider, account_id, collapsed FROM repos").get(), { id: 7, provider: "github", account_id: 0, collapsed: 1 });
  assert.equal(sqlite.prepare("SELECT data FROM snapshots WHERE repo_id = 7").get().data, '{"test":true}');
  sqlite.prepare("INSERT INTO repos (space_id, provider, owner, name) VALUES (1, 'bitbucket', 'equipo', 'repo')").run();

  saveAuth({ accessToken: "legacy-token", refreshToken: null, expiresAt: null });
  global.fetch = async (url, options) => {
    const target = new URL(url);
    if (target.hostname === "api.github.com" && target.pathname === "/user") {
      return Response.json({ login: options.headers.Authorization === "Bearer github-work" ? "trabajo" : "personal", avatar_url: "" });
    }
    if (target.hostname === "api.bitbucket.org" && target.pathname === "/2.0/user") {
      return Response.json({ display_name: "cliente", links: { avatar: { href: "https://example.com/avatar" } } });
    }
    if (target.hostname === "api.bitbucket.org" && target.pathname === "/2.0/repositories/team/repo/src/main/datos.csv") {
      assert.equal(options.headers.Authorization, "Bearer bitbucket-secret");
      return new Response("a,b\n1,2");
    }
    throw new Error(`URL inesperada: ${target.href}`);
  };
  const github = await saveAccount("github", "Trabajo", "github-work");
  const bitbucket = await saveAccount("bitbucket", "Cliente", "bitbucket-secret");
  assert.equal(accountCredential(0).token, "legacy-token");
  assert.deepEqual(accountCredential(github.id), { provider: "github", token: "github-work" });
  assert.deepEqual(accountCredential(bitbucket.id), { provider: "bitbucket", token: "bitbucket-secret" });
  assert.equal(listAccounts().length, 3);
  assert.notEqual(sqlite.prepare("SELECT token FROM accounts WHERE id = ?").get(bitbucket.id).token, "bitbucket-secret");
  sqlite.prepare("UPDATE repos SET account_id = ? WHERE provider = 'bitbucket'").run(bitbucket.id);
  assert.throws(() => deleteAccount(bitbucket.id), /asociada/);
  const source = await locateSource("https://bitbucket.org/team/repo/src/main/datos.csv", accountCredential(bitbucket.id));
  assert.equal(source.kind, "bitbucket");
  assert.equal(source.text, "a,b\n1,2");
  assert.equal(await loadSourceText(source, accountCredential(bitbucket.id)), "a,b\n1,2");
  await assert.rejects(locateSource("https://bitbucket.org/team/repo/src/main/datos.csv", accountCredential(github.id)), /no corresponde/);
  const email = "demo@example.org";
  const token = "example-token_with=suffix";
  const requests = [];
  global.fetch = async (url, options) => {
    requests.push(options.headers.Authorization);
    return new URL(url).pathname === "/2.0/user"
      ? Response.json({ display_name: "cliente", links: { avatar: { href: "" } } })
      : new Response("a,b\n1,2");
  };
  const updated = await saveAccount("bitbucket", "Cliente", token, bitbucket.id, email);
  assert.equal(updated.id, bitbucket.id);
  assert.doesNotMatch(JSON.stringify([updated, listAccounts()]), /demo@example|example-token/);
  assert.equal(await loadSourceText(source, accountCredential(bitbucket.id)), "a,b\n1,2");
  const basic = `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}`;
  assert.deepEqual(requests, [basic, basic]);
  for (const status of [401, 403]) {
    global.fetch = async () => new Response(null, { status });
    await assert.rejects(saveAccount("bitbucket", "Cliente", "invalid", bitbucket.id, email), {
      statusCode: status, message: status === 401 ? /401/ : /read:user:bitbucket/,
    });
    assert.deepEqual(accountCredential(bitbucket.id), { provider: "bitbucket", email, token });
  }
  deleteAccount(github.id);
  assert.throws(() => accountCredential(github.id), /No se encontró/);
});
