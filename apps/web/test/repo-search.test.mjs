import assert from "node:assert/strict";
import { test } from "node:test";
import { matchesRepoSearch, repoSearchTerms } from "../src/repo-search.ts";

test("separa los términos por comas, elimina espacios y omite términos vacíos", () => {
  assert.deepEqual(repoSearchTerms("  API,  Web ,, feature test, "), ["api", "web", "feature test"]);
  assert.deepEqual(repoSearchTerms(" ,  , "), []);
});

test("coincide con cualquiera de los términos sin distinguir mayúsculas", () => {
  const terms = repoSearchTerms(" API, Web ");
  assert.equal(matchesRepoSearch("owner/my-API", terms), true);
  assert.equal(matchesRepoSearch("feature/WEB", terms), true);
  assert.equal(matchesRepoSearch("feature/mobile", terms), false);
  assert.equal(matchesRepoSearch("anything", []), false);
});
