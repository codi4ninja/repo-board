const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

test("el estado de la rama corresponde al PR creado más recientemente", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "repo-board-github-test-"));
  process.env.DATA_DIR = dataDir;
  process.env.GITHUB_TOKEN = "test-token";
  const { fetchRepository } = await import("../dist/github.js");
  const { sqlite } = await import("../dist/db.js");
  t.after(() => {
    sqlite.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const pull = (number, state, isDraft = false) => ({ number, state, isDraft, mergedAt: state === "MERGED" ? "2025-01-01T00:00:00Z" : null });
  const branch = (name, pulls, committedDate = new Date().toISOString()) => ({
    name,
    target: { committedDate, author: { name: "Test", user: null } },
    associatedPullRequests: { nodes: pulls },
  });
  const refs = [
    branch("new-open", [pull(1, "MERGED"), pull(2, "OPEN")]),
    branch("new-draft", [pull(4, "OPEN", true), pull(3, "CLOSED")]),
    branch("new-closed", [pull(6, "CLOSED"), pull(5, "MERGED")]),
    branch("new-merged", [pull(7, "CLOSED"), pull(8, "MERGED")]),
    branch("inactive", [], "2000-01-01T00:00:00Z"),
  ];
  const originalFetch = global.fetch;
  t.after(() => { global.fetch = originalFetch; });
  global.fetch = async (_url, options) => {
    const { query } = JSON.parse(options.body);
    assert.match(query, /associatedPullRequests\(first: 10, states: \[OPEN, CLOSED, MERGED\], orderBy: \{field: CREATED_AT, direction: DESC\}\)/);
    return new Response(JSON.stringify({ data: { repository: {
      name: "repo", owner: { login: "owner" }, url: "https://example.com", defaultBranchRef: { name: "main" },
      refs: { nodes: refs }, branchProtectionRules: { nodes: [] },
      pullRequests: { nodes: [] }, closedPullRequests: { nodes: [] },
    } } }), { status: 200 });
  };
  const snapshot = await fetchRepository("owner", "repo", 30, []);
  assert.deepEqual(snapshot.branches.map(({ name, staleKind }) => [name, staleKind]), [
    ["new-open", null], ["new-draft", null], ["new-closed", "closed"], ["new-merged", "merged"], ["inactive", "inactive"],
  ]);
});
