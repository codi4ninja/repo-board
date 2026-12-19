import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { LANGUAGES } from "../src/i18n.ts";
import { PROVIDERS } from "../src/providers.ts";

test("cada proveedor ofrece ayuda de token en todos los idiomas", async () => {
  for (const { id } of PROVIDERS) {
    for (const { code } of LANGUAGES) {
      const path = new URL(`../../../help/${id}/${code}.md`, import.meta.url);
      const markdown = await readFile(path, "utf8");
      assert.match(markdown, /^# .+/m, `${id}/${code}: falta el título`);
      assert.match(markdown, /\]\(https:\/\//, `${id}/${code}: falta un enlace de ayuda`);
    }
  }
});
