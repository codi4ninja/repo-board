import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";
import { fetchRepositoryFile, MAX_FILE_BYTES } from "./github.js";
import { fetchBitbucketFile } from "./bitbucket.js";
import type { Provider } from "./accounts.js";

export type SourceFormat = "csv" | "json" | "xml" | "rss";
export type Cell = string | number | boolean | null;
export type ParsedTable = { columns: string[]; rows: Cell[][]; truncated: boolean };
export type SourceKind = "github" | "bitbucket" | "web" | "local";
export type LocatedSource = { kind: SourceKind; owner: string; repo: string; path: string; ref: string | null; format: SourceFormat; text: string };
export type StoredLocation = { kind: SourceKind; owner: string; repo: string; path: string; ref: string | null };
export type SourceCredential = { provider: Provider; token: string };

export const MAX_ROWS = 20_000;
export const MAX_COLUMNS = 200;
const FETCH_TIMEOUT_MS = 15_000;

const invalid = (message: string) => Object.assign(new Error(message), { statusCode: 422 });
const projectRoot = process.env.REPO_BOARD_LOCAL_ROOT ?? fileURLToPath(new URL("../../..", import.meta.url));

const extensions: Record<string, SourceFormat> = { csv: "csv", json: "json", xml: "xml", rss: "rss", atom: "rss" };

export function formatFromPath(path: string): SourceFormat | null {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return path.includes(".") ? extensions[extension] ?? null : null;
}

function looksLikeFeed(text: string): boolean {
  return /<(rss|feed|rdf:RDF)[\s>]/i.test(text.slice(0, 4000));
}

type Candidate = { owner: string; repo: string; path: string; ref: string | null };

const ownerPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?$/;
const repoPattern = /^[A-Za-z0-9_.-]{1,100}$/;

// Acepta la URL del archivo en GitHub (blob o raw) o la forma corta owner/repo/ruta/archivo.csv[@rama].
// En las URLs la rama puede contener barras, así que se devuelven varias interpretaciones posibles.
export function addressCandidates(input: string): Candidate[] {
  const text = input.trim();
  const fail = () => invalid("La dirección debe ser la URL del archivo en GitHub o tener el formato owner/repo/ruta/archivo.csv.");
  let owner = "";
  let repo = "";
  let rest: string[] = [];
  let urlMode = false;
  let explicitRef: string | null = null;

  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try { url = new URL(text); } catch { throw fail(); }
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (url.hostname === "github.com" || url.hostname === "www.github.com") {
      if (parts.length < 5 || !["blob", "raw"].includes(parts[2])) throw fail();
      [owner, repo] = parts;
      rest = parts.slice(3);
    } else if (url.hostname === "raw.githubusercontent.com") {
      if (parts.length < 4) throw fail();
      [owner, repo] = parts;
      rest = parts.slice(2);
    } else {
      throw fail();
    }
    urlMode = true;
  } else {
    let body = text;
    const at = body.lastIndexOf("@");
    if (at > 0) { explicitRef = body.slice(at + 1) || null; body = body.slice(0, at); }
    const parts = body.split("/").filter(Boolean);
    if (parts.length < 3) throw fail();
    [owner, repo] = parts;
    rest = parts.slice(2);
  }

  if (!ownerPattern.test(owner) || !repoPattern.test(repo)) throw fail();
  const candidates: Candidate[] = [];
  if (urlMode) {
    for (let split = 1; split < rest.length && split <= 5; split += 1) {
      candidates.push({ owner, repo, ref: rest.slice(0, split).join("/"), path: rest.slice(split).join("/") });
    }
  } else {
    candidates.push({ owner, repo, ref: explicitRef, path: rest.join("/") });
  }
  const safe = candidates.filter((candidate) => candidate.path.length > 0 && candidate.path.length <= 500
    && !candidate.path.split("/").some((segment) => segment === ".." || segment === ".")
    && (candidate.ref === null || /^[^\s~^:?*[\\]{1,200}$/.test(candidate.ref)));
  if (safe.length === 0) throw fail();
  return safe;
}

function bitbucketCandidates(input: string): Candidate[] {
  const text = input.trim();
  let parts: string[];
  let urlMode = false;
  let ref: string | null = null;
  if (/^https?:\/\//i.test(text)) {
    let url: URL;
    try { url = new URL(text); } catch { throw invalid("La URL de Bitbucket no es válida."); }
    if (url.protocol !== "https:" || url.hostname !== "bitbucket.org" || url.username || url.password) throw invalid("La URL de Bitbucket no es válida.");
    parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts[2] !== "src") throw invalid("Indica la URL de un archivo de Bitbucket.");
    parts.splice(2, 1);
    urlMode = true;
  } else {
    let body = text;
    const at = body.lastIndexOf("@");
    if (at > 0) { ref = body.slice(at + 1) || null; body = body.slice(0, at); }
    parts = body.split("/");
  }
  const [owner, repo, ...rest] = parts;
  if (!owner || !repo || !rest.length || [owner, repo].some((part) => part === "." || part === ".." || /[\s\\/]/.test(part))) {
    throw invalid("Indica el archivo con formato workspace/repo/ruta o mediante su URL de Bitbucket.");
  }
  const candidates = urlMode
    ? rest.slice(1).map((_, index) => ({ owner, repo, ref: rest.slice(0, index + 1).join("/"), path: rest.slice(index + 1).join("/") }))
    : [{ owner, repo, ref, path: rest.join("/") }];
  const safe = candidates.filter((candidate) => candidate.path.length > 0 && candidate.path.length <= 500
    && !candidate.path.split("/").some((segment) => !segment || segment === "." || segment === "..")
    && (candidate.ref === null || /^[^\s~^:?*[\\]{1,200}$/.test(candidate.ref)));
  if (!safe.length) throw invalid("La dirección del archivo de Bitbucket no es válida.");
  return safe;
}

async function readRepositoryFile(kind: "github" | "bitbucket", candidate: Candidate, credential?: SourceCredential): Promise<string | null> {
  if (credential && credential.provider !== kind) throw invalid("La cuenta seleccionada no corresponde al proveedor del archivo.");
  if (kind === "bitbucket") {
    if (!credential) throw invalid("Selecciona una cuenta de Bitbucket.");
    return await fetchBitbucketFile(candidate.owner, candidate.repo, candidate.path, candidate.ref, credential);
  }
  return await fetchRepositoryFile(candidate.owner, candidate.repo, candidate.path, candidate.ref, credential);
}

const tooBig = () => invalid("El archivo supera el máximo de 10 MB.");

function localPathFrom(text: string): string | null {
  if (/^file:\/\//i.test(text)) {
    try { return fileURLToPath(text); } catch { throw invalid("La URL file:// no es válida."); }
  }
  if (/^[A-Za-z]:[\\/]/.test(text) || text.startsWith("\\\\") || text.startsWith("/")) return resolve(text);
  if (/^\.{1,2}[\\/]/.test(text)) return resolve(projectRoot, text);
  return null;
}

async function readLocal(path: string): Promise<string | null> {
  let info;
  try { info = await stat(path); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw invalid(`No se pudo leer el archivo local: ${(error as Error).message}`);
  }
  if (!info.isFile()) throw invalid("La ruta local no es un archivo.");
  if (info.size > MAX_FILE_BYTES) throw tooBig();
  return await readFile(path, "utf8");
}

function formatFromContentType(type: string): SourceFormat | null {
  if (/json/i.test(type)) return "json";
  if (/csv/i.test(type)) return "csv";
  if (/(rss|atom)/i.test(type)) return "rss";
  if (/xml/i.test(type)) return "xml";
  return null;
}

async function readWeb(url: string): Promise<{ text: string; contentType: string } | null> {
  let response: Response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), headers: { "User-Agent": "Repo-Board", Accept: "*/*" } }); }
  catch { throw invalid("No se pudo conectar con la dirección web (error de red o tiempo de espera agotado)."); }
  if (response.status === 404) return null;
  if (!response.ok) throw invalid(`El servidor web respondió con HTTP ${response.status}.`);
  if (Number(response.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) throw tooBig();
  const text = await response.text();
  if (text.length > MAX_FILE_BYTES) throw tooBig();
  return { text, contentType: response.headers.get("content-type") ?? "" };
}

function refineFormat(format: SourceFormat, text: string): SourceFormat {
  return format === "xml" && looksLikeFeed(text) ? "rss" : format;
}

// Acepta una URL de GitHub, una URL web, una ruta local (absoluta, file:// o ./relativa a la raíz del proyecto) o owner/repo/ruta.
export async function locateSource(address: string, credential?: SourceCredential): Promise<LocatedSource> {
  const input = address.trim();
  const localPath = localPathFrom(input);
  if (localPath) {
    const format = formatFromPath(localPath);
    if (!format) throw invalid("Formato no admitido: el archivo debe ser .csv, .json, .xml o .rss.");
    const text = await readLocal(localPath);
    if (text === null) throw invalid("No se encontró el archivo local. Comprueba la ruta.");
    return { kind: "local", owner: "", repo: "", path: localPath, ref: null, format: refineFormat(format, text), text };
  }

  if (/^https?:\/\//i.test(input)) {
    let url: URL;
    try { url = new URL(input); } catch { throw invalid("La URL no es válida."); }
    if (!["github.com", "www.github.com", "raw.githubusercontent.com", "bitbucket.org"].includes(url.hostname)) {
      const loaded = await readWeb(url.href);
      if (!loaded) throw invalid("No se encontró el recurso web (HTTP 404).");
      const format = formatFromPath(url.pathname) ?? formatFromContentType(loaded.contentType);
      if (!format) throw invalid("Formato no admitido: la URL debe terminar en .csv, .json, .xml o .rss, o el servidor debe indicar su tipo.");
      return { kind: "web", owner: "", repo: "", path: url.href, ref: null, format: refineFormat(format, loaded.text), text: loaded.text };
    }
  }

  const kind = /^https?:\/\//i.test(input) ? (new URL(input).hostname === "bitbucket.org" ? "bitbucket" : "github") : (credential?.provider ?? "github");
  const candidates = kind === "bitbucket" ? bitbucketCandidates(input) : addressCandidates(input);
  const supported = candidates.filter((candidate) => formatFromPath(candidate.path));
  if (supported.length === 0) throw invalid("Formato no admitido: el archivo debe ser .csv, .json, .xml o .rss.");
  for (const candidate of supported) {
    const text = await readRepositoryFile(kind, candidate, credential);
    if (text === null) continue;
    return { kind, ...candidate, format: refineFormat(formatFromPath(candidate.path) as SourceFormat, text), text };
  }
  throw invalid("No se encontró el archivo en GitHub. Comprueba la dirección y que tu token tenga acceso al repositorio.");
}

export async function locateMarkdownSource(address: string, credential?: SourceCredential): Promise<StoredLocation & { format: "md" }> {
  let url: URL;
  try { url = new URL(address); } catch { throw invalid("Indica una URL web válida para el archivo Markdown."); }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw invalid("La URL debe usar HTTP o HTTPS y no contener credenciales.");
  }
  if (!/\.md$/i.test(url.pathname)) throw invalid("La dirección debe apuntar a un archivo .md.");

  if (["github.com", "www.github.com", "raw.githubusercontent.com"].includes(url.hostname)) {
    for (const candidate of addressCandidates(url.href)) {
      if (!/\.md$/i.test(candidate.path)) continue;
      if (await readRepositoryFile("github", candidate, credential) !== null) {
        return { kind: "github", ...candidate, format: "md" };
      }
      if (url.hostname === "bitbucket.org") {
        for (const candidate of bitbucketCandidates(url.href)) {
          if (/\.md$/i.test(candidate.path) && await readRepositoryFile("bitbucket", candidate, credential) !== null) {
            return { kind: "bitbucket", ...candidate, format: "md" };
          }
        }
        throw invalid("No se encontró el archivo Markdown en Bitbucket. Comprueba la dirección y los permisos del token.");
      }
    }
    throw invalid("No se encontró el archivo Markdown en GitHub. Comprueba la dirección y los permisos del token.");
  }
  if (await readWeb(url.href) === null) throw invalid("No se encontró el archivo Markdown (HTTP 404).");
  return { kind: "web", owner: "", repo: "", path: url.href, ref: null, format: "md" };
}

// Vuelve a leer una fuente ya guardada. Devuelve null si el origen ya no existe.
export async function loadSourceText(source: StoredLocation, credential?: SourceCredential): Promise<string | null> {
  if (source.kind === "local") return await readLocal(source.path);
  if (source.kind === "web") return (await readWeb(source.path))?.text ?? null;
  return await readRepositoryFile(source.kind, source, credential);
}

const MAX_DOC_CHARS = 200_000;
const withMarkdownExtension = (path: string) => path.replace(/\.[^./\\]+$/, "") + ".md";

// La documentación es opcional: el mismo nombre con extensión .md junto al archivo. Cualquier fallo se trata como "sin documentación".
export async function loadSourceDoc(source: StoredLocation, credential?: SourceCredential): Promise<string | null> {
  if (source.kind === "github" || source.kind === "bitbucket") {
    const text = await readRepositoryFile(source.kind, { ...source, path: withMarkdownExtension(source.path) }, credential);
    return text === null || !text.trim() ? null : text.slice(0, MAX_DOC_CHARS);
  }
  try {
    let text: string | null;
    if (source.kind === "local") text = await readLocal(withMarkdownExtension(source.path));
    else if (source.kind === "web") {
      const url = new URL(source.path);
      url.pathname = withMarkdownExtension(url.pathname);
      text = (await readWeb(url.href))?.text ?? null;
    } else text = null;
    return text === null || !text.trim() ? null : text.slice(0, MAX_DOC_CHARS);
  } catch {
    return null;
  }
}

function uniqueColumns(names: string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((raw, index) => {
    const base = raw.trim() || `columna ${index + 1}`;
    const count = (seen.get(base) ?? 0) + 1;
    seen.set(base, count);
    return count === 1 ? base : `${base} (${count})`;
  });
}

function detectDelimiter(text: string): string {
  const newline = text.search(/\r?\n/);
  const header = newline === -1 ? text : text.slice(0, newline);
  const candidates = [",", ";", "\t", "|"];
  const counts = candidates.map((delimiter) => header.split(delimiter).length - 1);
  const best = Math.max(...counts);
  return best > 0 ? candidates[counts.indexOf(best)] : ",";
}

function parseDelimited(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const endField = () => { row.push(field); field = ""; };
  const endRow = () => { endField(); if (row.length > 1 || row[0] !== "") rows.push(row); row = []; };
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === "\"") {
        if (text[index + 1] === "\"") { field += "\""; index += 1; } else quoted = false;
      } else field += char;
    } else if (char === "\"" && field === "") quoted = true;
    else if (char === delimiter) endField();
    else if (char === "\n") endRow();
    else if (char === "\r") { if (text[index + 1] === "\n") index += 1; endRow(); }
    else field += char;
  }
  if (field !== "" || row.length > 0) endRow();
  return rows;
}

function tableFromMatrix(matrix: string[][]): ParsedTable {
  if (matrix.length === 0) throw invalid("El archivo CSV está vacío.");
  const width = Math.min(MAX_COLUMNS, Math.max(...matrix.map((row) => row.length)));
  const header = Array.from({ length: width }, (_, index) => matrix[0][index] ?? "");
  const body = matrix.slice(1);
  return {
    columns: uniqueColumns(header),
    rows: body.slice(0, MAX_ROWS).map((row) => Array.from({ length: width }, (_, index) => row[index] ?? null)),
    truncated: body.length > MAX_ROWS,
  };
}

function flatten(value: unknown, prefix: string, out: Map<string, Cell>, depth = 0): void {
  const key = prefix || "valor";
  if (value === null || value === undefined) out.set(key, null);
  else if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") out.set(key, value);
  else if (Array.isArray(value)) {
    const primitive = value.every((item) => item === null || ["string", "number", "boolean"].includes(typeof item));
    out.set(key, primitive ? value.join(", ") : JSON.stringify(value));
  } else if (typeof value === "object") {
    if (depth >= 3) { out.set(key, JSON.stringify(value)); return; }
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) out.set(key, null);
    for (const [name, child] of entries) flatten(child, prefix ? `${prefix}.${name}` : name, out, depth + 1);
  }
}

function tableFromRecords(records: unknown[]): ParsedTable {
  if (records.length === 0) throw invalid("El archivo no contiene registros.");
  const flat = records.slice(0, MAX_ROWS).map((record) => {
    const cells = new Map<string, Cell>();
    flatten(record, "", cells);
    return cells;
  });
  const names: string[] = [];
  const known = new Set<string>();
  for (const cells of flat) {
    for (const name of cells.keys()) {
      if (!known.has(name) && names.length < MAX_COLUMNS) { known.add(name); names.push(name); }
    }
  }
  return {
    columns: names,
    rows: flat.map((cells) => names.map((name) => cells.get(name) ?? null)),
    truncated: records.length > MAX_ROWS,
  };
}

function recordsFromJson(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object") {
    const arrays = Object.values(value).filter((child): child is unknown[] => Array.isArray(child) && child.length > 0);
    if (arrays.length > 0) return arrays.reduce((best, current) => current.length > best.length ? current : best);
  }
  return [value];
}

const xmlParser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: "@", textNodeName: "#text",
  parseTagValue: false, parseAttributeValue: false, trimValues: true,
});

function largestRepeated(node: unknown, depth = 0): unknown[] | null {
  if (depth > 6 || !node || typeof node !== "object") return null;
  let best: unknown[] | null = null;
  for (const child of Object.values(node as Record<string, unknown>)) {
    const candidate = Array.isArray(child) ? child : largestRepeated(child, depth + 1);
    if (candidate && candidate.length > (best?.length ?? 0)) best = candidate;
  }
  return best;
}

function recordsFromXml(root: Record<string, unknown>, format: SourceFormat): unknown[] {
  const channel = (root.rss as { channel?: { item?: unknown } } | undefined)?.channel;
  const feedItems = channel?.item
    ?? (root.feed as { entry?: unknown } | undefined)?.entry
    ?? (root["rdf:RDF"] as { item?: unknown } | undefined)?.item;
  if (format === "rss" && feedItems !== undefined) return Array.isArray(feedItems) ? feedItems : [feedItems];
  const repeated = largestRepeated(root);
  if (repeated) return repeated;
  const [content] = Object.values(root);
  return [content ?? root];
}

export function parseTable(format: SourceFormat, rawText: string): ParsedTable {
  const text = rawText.replace(/^\uFEFF/, "");
  if (!text.trim()) throw invalid("El archivo está vacío.");
  if (format === "csv") return tableFromMatrix(parseDelimited(text, detectDelimiter(text)));
  if (format === "json") {
    let value: unknown;
    try { value = JSON.parse(text); } catch { throw invalid("El archivo no es un JSON válido."); }
    return tableFromRecords(recordsFromJson(value));
  }
  let root: Record<string, unknown>;
  try { root = xmlParser.parse(text) as Record<string, unknown>; } catch { throw invalid("El archivo no es un XML válido."); }
  const { "?xml": _declaration, ...content } = root;
  if (Object.keys(content).length === 0) throw invalid("El archivo XML no contiene datos.");
  return tableFromRecords(recordsFromXml(content, format));
}
