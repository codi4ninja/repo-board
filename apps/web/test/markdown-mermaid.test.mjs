import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

globalThis.localStorage = { getItem: () => "es" };
const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL("..", import.meta.url)),
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
});
after(() => server.close());
const { MarkdownContent } = await server.ssrLoadModule("/src/DocDialog.tsx");
const render = (markdown) => renderToStaticMarkup(createElement(MarkdownContent, { markdown }));

test("los bloques Mermaid se preparan como diagramas y no como código", () => {
  const html = render("```mermaid\nflowchart LR\n A --> B\n```\n\n```mermaid\nflowchart TB\n C --> D\n```");
  assert.equal((html.match(/Cargando…/g) ?? []).length, 2);
  assert.doesNotMatch(html, /language-mermaid|flowchart/);
});

test("los demás bloques y el código en línea conservan su formato", () => {
  const html = render("```js\nconst value = 1;\n```\n\n`mermaid`");
  assert.match(html, /<pre><code class="language-js">const value = 1;/);
  assert.match(html, /<code>mermaid<\/code>/);
  assert.doesNotMatch(html, /Cargando…/);
});
