const assert = require("node:assert/strict");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { test } = require("node:test");

test("las credenciales y las consultas de los proveedores permanecen aisladas", async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), "repo-board-adapters-"));
  process.env.DATA_DIR = dataDir;
  process.env.GITHUB_TOKEN = "";
  const github = await import("../dist/github.js");
  const bitbucket = await import("../dist/bitbucket.js");
  const { saveAuth, getAuth } = await import("../dist/crypto.js");
  const { sqlite } = await import("../dist/db.js");
  const originalFetch = global.fetch;
  t.after(() => {
    global.fetch = originalFetch;
    sqlite.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  await t.test("un error de una cuenta explícita no elimina la sesión anterior", async () => {
    saveAuth({ accessToken: "legacy-token", refreshToken: null, expiresAt: null });
    const seen = [];
    global.fetch = async (url, options) => {
      seen.push([String(url), options.headers.Authorization]);
      return new Response(JSON.stringify({ login: "personal" }), { status: options.headers.Authorization === "Bearer bad" ? 401 : 200 });
    };
    await assert.rejects(github.currentUser({ token: "bad" }), /token de GitHub/);
    assert.equal(getAuth().accessToken, "legacy-token");
    await Promise.all([github.currentUser({ token: "work" }), github.currentUser()]);
    assert.deepEqual(seen.map((entry) => entry[1]), ["Bearer bad", "Bearer work", "Bearer legacy-token"]);
  });

  await t.test("lee el usuario y la caducidad del token sin consultar correos", async () => {
    let requests = 0;
    global.fetch = async (url, options) => {
      requests++;
      assert.equal(options.headers.Authorization, "Bearer github-token");
      assert.equal(options.redirect, "manual");
      if (url === "https://api.github.com/user") return Response.json(
        { login: "personal" },
        { headers: { "GitHub-Authentication-Token-Expiration": "2027-05-10 12:00:00 UTC" } },
      );
      throw new Error(`URL inesperada: ${url}`);
    };
    assert.deepEqual(await github.githubAccountDetails({ token: "github-token" }), {
      login: "personal", expiresAt: "2027-05-10T12:00:00.000Z",
    });
    assert.equal(requests, 1);
  });

  await t.test("distingue caducidad desconocida de errores de consulta", async () => {
    global.fetch = async () => Response.json({ login: "personal" });
    assert.deepEqual(await github.githubAccountDetails({ token: "github-token" }), {
      login: "personal", expiresAt: null,
    });
    global.fetch = async () => new Response("", { status: 500 });
    await assert.rejects(github.githubAccountDetails({ token: "github-token" }), /HTTP 500/);
    global.fetch = async () => Response.json({ login: "personal" }, { headers: { "GitHub-Authentication-Token-Expiration": "invalid" } });
    await assert.rejects(github.githubAccountDetails({ token: "github-token" }), /fecha de caducidad no válida/);
  });

  await t.test("Bitbucket pagina espacios y repositorios con el token de esa cuenta", async () => {
    const urls = [];
    global.fetch = async (url, options) => {
      urls.push(String(url));
      assert.equal(options.headers.Authorization, "Bearer bitbucket-token");
      assert.equal(options.redirect, "manual");
      if (url.pathname === "/2.0/user/workspaces") {
        if (url.search === "?page=2") return Response.json({ values: [] });
        return Response.json({ values: [{ workspace: { slug: "team" } }], next: "https://api.bitbucket.org/2.0/user/workspaces?page=2" });
      }
      if (url.pathname === "/2.0/repositories/team") {
        return Response.json({ values: [{
          uuid: "{repo-id}", full_name: "team/repo", is_private: true, description: null, language: "TypeScript",
          updated_on: "2026-01-01T00:00:00Z", links: { html: { href: "https://bitbucket.org/team/repo" } },
        }] });
      }
      throw new Error(`URL inesperada: ${url}`);
    };
    const repos = await bitbucket.listBitbucketRepositories({ token: "bitbucket-token" });
    assert.deepEqual(repos, [{
      id: "{repo-id}", fullName: "team/repo", workspace: "team", avatarUrl: null, private: true,
      url: "https://bitbucket.org/team/repo", description: null, language: "TypeScript", updatedAt: "2026-01-01T00:00:00Z",
    }]);
    assert.equal(urls.length, 3);
  });

  await t.test("rechaza páginas externas sin enviarles el token", async () => {
    let requests = 0;
    global.fetch = async () => {
      requests++;
      return Response.json({ values: [], next: "https://example.com/steal" });
    };
    await assert.rejects(bitbucket.listBitbucketRepositories({ token: "secret" }), /dirección de API no válida/);
    assert.equal(requests, 1);
  });

  await t.test("no sigue redirecciones de Bitbucket con la credencial", async () => {
    let requests = 0;
    global.fetch = async () => {
      requests++;
      return new Response(null, { status: 302, headers: { Location: "https://example.com/" } });
    };
    await assert.rejects(bitbucket.currentBitbucketUser({ token: "secret" }), /HTTP 302/);
    assert.equal(requests, 1);
  });

  await t.test("obtiene archivos con la rama principal y escapa sus componentes", async () => {
    const urls = [];
    global.fetch = async (url) => {
      urls.push(String(url));
      if (url.pathname === "/2.0/repositories/team/repo") return Response.json({ mainbranch: { name: "release/one" } });
      return new Response("a,b\n1,2");
    };
    assert.equal(await bitbucket.fetchBitbucketFile("team", "repo", "data/a b.csv", null, { token: "test" }), "a,b\n1,2");
    assert.equal(urls[1], "https://api.bitbucket.org/2.0/repositories/team/repo/src/release%2Fone/data/a%20b.csv");
    await assert.rejects(bitbucket.fetchBitbucketFile("team", "repo", "../secret", "main", { token: "test" }), /ruta del archivo/);
    await assert.rejects(bitbucket.fetchBitbucketFile("..", "repo", "a.csv", "main", { token: "test" }), /espacio de trabajo/);
    await assert.rejects(bitbucket.fetchBitbucketFile("team", "repo", "a.csv", "..", { token: "test" }), /referencia/);
  });

  await t.test("interrumpe la descarga si el archivo supera el límite", async () => {
    global.fetch = async () => new Response(new Uint8Array(10 * 1024 * 1024 + 1));
    await assert.rejects(bitbucket.fetchBitbucketFile("team", "repo", "data.csv", "main", { token: "test" }), /10 MB/);
  });

  await t.test("normaliza PR, CI, ramas y protecciones de Bitbucket", async () => {
    let forbidRestrictions = false;
    global.fetch = async (url, options) => {
      assert.equal(options.headers.Authorization, "Bearer bitbucket-token");
      const path = url.pathname;
      if (path === "/2.0/repositories/team/repo") return Response.json({
        uuid: "{repo-id}", full_name: "team/repo", mainbranch: { name: "main" }, links: { html: { href: "https://bitbucket.org/team/repo" } },
      });

      if (path.endsWith("/refs/branches")) return Response.json({ values: [
        { name: "main", target: { date: "2000-01-01T00:00:00Z" } },
        { name: "release/one", target: { date: "2000-01-01T00:00:00Z" } },
        { name: "feature/old", target: { date: "2000-01-01T00:00:00Z", author: { raw: "Author" } } },
        { name: "feature/open", target: { date: "2026-01-01T00:00:00Z" } },
      ] });
      if (path.endsWith("/branch-restrictions")) {
        return forbidRestrictions ? new Response("", { status: 403 }) : Response.json({ values: [
          { branch_match_kind: "branching_model", branch_type: "release" },
        ] });
      }
      if (path.endsWith("/branching-model")) return Response.json({ branch_types: [{ kind: "release", prefix: "release/" }] });
      if (path.endsWith("/pullrequests/2")) return Response.json({ participants: [{ state: "changes_requested" }] });
      if (path.endsWith("/mergeability/checks")) return Response.json({ values: [
        { type: "git_mergeability_check", status: "PASSED", reason: "clean" },
      ] });
      if (path.endsWith("/pullrequests")) {
        if (url.searchParams.has("pagelen")) {
          return Response.json({ error: { message: "Invalid pagelen" } }, { status: 400 });
        }
        const pulls = [
        { id: 1, title: "Merged", state: "MERGED", created_on: "2026-01-01", updated_on: "2026-01-02", links: { html: { href: "https://bitbucket.org/team/repo/pull-requests/1" } }, author: null, source: { branch: { name: "feature/old" }, repository: { full_name: "team/repo" } } },
        { id: 2, title: "Open", state: "OPEN", created_on: "2026-01-01", updated_on: "2026-01-02", links: { html: { href: "https://bitbucket.org/team/repo/pull-requests/2" } }, author: null, source: { branch: { name: "feature/open" }, commit: { hash: "abc123" }, repository: { full_name: "team/repo" } }, participants: [{ state: "changes_requested" }] },
        ];
        return Response.json({
          values: url.searchParams.has("page") ? [pulls[1]] : [pulls[0]],
          next: url.searchParams.has("page") ? undefined : `${url.href}&page=2`,
        });
      }
      if (path.endsWith("/commit/abc123/statuses")) return Response.json({ values: [{ state: "SUCCESSFUL" }, { state: "FAILED" }] });
      throw new Error(`URL inesperada: ${url}`);
    };
    const snapshot = await bitbucket.fetchBitbucketRepository("team", "repo", 30, [], { token: "bitbucket-token" });
    assert.equal(snapshot.remoteId, "{repo-id}");
    assert.equal(snapshot.protectionAvailable, true);
    assert.equal(snapshot.branches.find((branch) => branch.name === "main").cicd, true);
    assert.equal(snapshot.branches.find((branch) => branch.name === "release/one").protected, true);
    assert.equal(snapshot.branches.find((branch) => branch.name === "feature/old").staleKind, "merged");
    assert.equal(snapshot.pullRequests[0].ci, "FAILURE");
    assert.equal(snapshot.pullRequests[0].reviewDecision, "CHANGES_REQUESTED");
    assert.equal(snapshot.pullRequests[0].mergeable, "MERGEABLE");
    assert.equal(snapshot.closedPullRequests.length, 1);
    forbidRestrictions = true;
    const unverified = await bitbucket.fetchBitbucketRepository("team", "repo", 30, [], { token: "bitbucket-token" });
    assert.equal(unverified.protectionAvailable, false);
  });

  await t.test("distingue revisiones y conflictos sin confundir otros bloqueos de merge", async () => {
    const cases = [
      { participants: [], git: { status: "PASSED", reason: "clean" }, review: "REVIEW_REQUIRED", merge: "MERGEABLE" },
      { participants: [{ role: "REVIEWER", approved: true }], git: { status: "FAILED", reason: "conflicts" }, review: "APPROVED", merge: "CONFLICTING" },
      { participants: [{ state: "approved" }, { state: "changes_requested" }], git: { status: "UNKNOWN" }, review: "CHANGES_REQUESTED", merge: "UNAVAILABLE" },
      { participants: [{ role: "REVIEWER", state: "approved" }, { role: "REVIEWER", approved: false }], git: { status: "PENDING" }, review: "REVIEW_REQUIRED", merge: "UNKNOWN" },
      { participants: [{ state: "approved" }], git: { status: "FAILED", reason: "merge_impossible" }, review: "APPROVED", merge: "UNAVAILABLE" },
    ];
    for (const scenario of cases) {
      global.fetch = async (url) => {
        const path = url.pathname;
        if (path.endsWith("/pullrequests/1")) return Response.json({ participants: scenario.participants });
        if (path.endsWith("/mergeability/checks")) return Response.json({ values: [
          { type: "git_mergeability_check", ...scenario.git },
          { type: "current_user_permission_check", status: "FAILED" },
        ] });
        if (path.endsWith("/pullrequests")) return Response.json({ values: [{
          id: 1, state: "OPEN", links: { html: { href: "" } }, author: null,
          source: { branch: { name: "feature" }, repository: null },
        }] });
        if (path.endsWith("/refs/branches") || path.endsWith("/branch-restrictions")) return Response.json({ values: [] });
        return Response.json({ full_name: "team/repo", links: { html: { href: "" } } });
      };
      const snapshot = await bitbucket.fetchBitbucketRepository("team", "repo", 30, [], { token: "test" });
      assert.equal(snapshot.pullRequests[0].reviewDecision, scenario.review);
      assert.equal(snapshot.pullRequests[0].mergeable, scenario.merge);
    }
  });

  await t.test("identifica la consulta rechazada y el detalle de Bitbucket", async () => {
    global.fetch = async (url) => {
      if (url.pathname.endsWith("/pullrequests")) {
        return Response.json({ error: { message: "Invalid pagelen" } }, { status: 400 });
      }
      return url.pathname.endsWith("/refs/branches") ? Response.json({ values: [] }) : Response.json({});
    };
    await assert.rejects(bitbucket.fetchBitbucketRepository("team", "repo", 30, [], { token: "test" }), {
      statusCode: 400, message: /HTTP 400 al consultar pullrequests\. Invalid pagelen/,
    });
  });

  await t.test("la eliminación usa la API y escapa el nombre de rama", async () => {
    global.fetch = async (url, options) => {
      assert.equal(url.href, "https://api.bitbucket.org/2.0/repositories/team/repo/refs/branches/feature%2Fone");
      assert.equal(options.method, "DELETE");
      return new Response(null, { status: 204 });
    };
    await bitbucket.deleteBitbucketBranch("team", "repo", "feature/one", { token: "bitbucket-token" });
  });
});
