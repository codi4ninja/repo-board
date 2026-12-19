const originalFetch = global.fetch;

global.fetch = async (input, init = {}) => {
  const url = new URL(input);
  if (!["api.github.com", "api.bitbucket.org"].includes(url.hostname)) return originalFetch(input, init);
  const authorization = init.headers?.Authorization;
  const response = (data) => Response.json(data);
  if (url.hostname === "api.github.com") {
    if (!["Bearer personal-token", "Bearer work-token"].includes(authorization)) return new Response("", { status: 401 });
    if (url.pathname === "/user") return Response.json(
      { login: authorization === "Bearer work-token" ? "work" : "personal", avatar_url: "" },
      { headers: { "GitHub-Authentication-Token-Expiration": "2027-05-10 12:00:00 UTC" } },
    );
    if (url.pathname === "/repos/team/repo") return response({ node_id: "github-id" });
    if (url.pathname === "/graphql") return response({ data: { repository: {
      id: "github-id", name: "repo", owner: { login: "team" }, url: "https://github.com/team/repo",
      defaultBranchRef: { name: "main" }, refs: { nodes: [] }, branchProtectionRules: { nodes: [] },
      pullRequests: { nodes: [] }, closedPullRequests: { nodes: [] },
    } } });
  } else {
    const basic = `Basic ${Buffer.from("demo@example.org:test-token_with=suffix").toString("base64")}`;
    if (authorization !== "Bearer bitbucket-token" && authorization !== basic) return new Response("", { status: 401 });
    const path = url.pathname;
    if (path === "/2.0/user") return response({ display_name: "cliente", links: { avatar: { href: "https://example.com/avatar" } } });
    if (path === "/2.0/user/workspaces") return response({ values: [{ workspace: { slug: "team" } }] });
    const repo = {
      uuid: "{bitbucket-id}", full_name: "team/repo", is_private: true, description: "", language: null,
      updated_on: "2026-01-01", mainbranch: { name: "main" }, links: { html: { href: "https://bitbucket.org/team/repo" } },
    };
    if (path === "/2.0/repositories/team") return response({ values: [repo] });
    if (path === "/2.0/repositories/team/repo") return response(repo);
    if (path.endsWith("/refs/branches")) return response({ values: [
      { name: "main", target: { date: "2020-01-01" } },
      { name: "old", target: { date: "2020-01-01" } },
    ] });
    if (path.endsWith("/pullrequests")) return response({ values: [] });
    if (path.endsWith("/branch-restrictions")) return new Response("", { status: 403 });
    if (path.endsWith("/src/main/data.csv")) return new Response("name,value\none,1");
    if (path.endsWith("/src/main/data.md")) return new Response("# Data");
  }
  return new Response("", { status: 404 });
};
