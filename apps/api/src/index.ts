import Fastify, { type FastifyRequest } from "fastify";
import fastifyStatic from "@fastify/static";
import { and, asc, eq, sql } from "drizzle-orm";
import { resolve } from "node:path";
import { z } from "zod";
import { dataSources, db, repos, spaceSettings, spaces, sqlite } from "./db.js";
import { clearToken } from "./crypto.js";
import {
  checkRepository, connectWithToken, currentUser, DEFAULT_CICD_BRANCHES, deleteBranch, fetchRepository, getToken,
  isCicdBranch, listUserRepositories, tokenSource, type RepositorySnapshot,
} from "./github.js";
import { loadSourceDoc, loadSourceText, locateMarkdownSource, locateSource, parseTable } from "./datasource.js";
import { notes, snapshots } from "./schema.js";
import { accountCredential, accountDetails, deleteAccount, listAccounts, saveAccount } from "./accounts.js";
import { checkBitbucketRepository, currentBitbucketUser, deleteBitbucketBranch, fetchBitbucketRepository, listBitbucketRepositories } from "./bitbucket.js";

const app = Fastify({ logger: true, bodyLimit: 256 * 1024 });
const streams = new Set<{ spaceId: number; send: (event: StoredEvent) => void }>();
const syncErrors = new Map<number, { message: string; statusCode: number | null }>();
function recordSyncError(repoId: number, error: unknown) {
  syncErrors.set(repoId, {
    message: error instanceof Error ? error.message : "Error al actualizar repositorio.",
    statusCode: error instanceof Error && "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : null,
  });
}
const staticDir = process.env.REPO_BOARD_STATIC_DIR;
let polling = false;

type StoredEvent = { id: number; spaceId: number; repoId: number; type: string; reference: string; payload: unknown; createdAt: string; seen: boolean };
type StoredRepo = typeof repos.$inferSelect;

function assertSameOrigin(request: FastifyRequest): void {
  const path = request.url.split("?")[0];
  if (path === "/api/health") return;
  const origin = request.headers.origin;
  const host = request.headers.host;
  const isEventStream = /^\/api\/spaces\/\d+\/events\/stream$/.test(path);
  let originHost = "";
  try { originHost = origin ? new URL(origin).host : ""; } catch { originHost = ""; }
  let localHost = false;
  try { localHost = ["localhost", "127.0.0.1", "::1"].includes(new URL(`http://${host}`).hostname); } catch { localHost = false; }
  const sameOrigin = originHost ? originHost === host : request.headers["sec-fetch-site"] === "same-origin";
  if (staticDir && path !== "/api" && !path.startsWith("/api/") && localHost) return;
  if (!localHost || !sameOrigin || (!isEventStream && request.headers["x-repo-board"] !== "1")) {
    const error = new Error("Solicitud local no válida.");
    Object.assign(error, { statusCode: 403 });
    throw error;
  }
}

app.addHook("onRequest", async (request) => assertSameOrigin(request));

if (staticDir) {
  await app.register(fastifyStatic, { root: resolve(staticDir), prefix: "/" });
}

function getSetting<T>(spaceId: number, key: string, fallback: T): T {
  const row = db.select().from(spaceSettings).where(and(eq(spaceSettings.spaceId, spaceId), eq(spaceSettings.key, key))).get();
  if (!row) return fallback;
  try { return JSON.parse(row.value) as T; } catch (error) {
    app.log.error({ key, error }, "No se pudo interpretar un ajuste guardado");
    return fallback;
  }
}

function setSetting(spaceId: number, key: string, value: unknown): void {
  db.insert(spaceSettings).values({ spaceId, key, value: JSON.stringify(value) })
    .onConflictDoUpdate({ target: [spaceSettings.spaceId, spaceSettings.key], set: { value: JSON.stringify(value) } }).run();
}

function readSnapshot(repoId: number): RepositorySnapshot | null {
  const row = db.select().from(snapshots).where(eq(snapshots.repoId, repoId)).get();
  if (!row) return null;
  try { return JSON.parse(row.data) as RepositorySnapshot; } catch (error) {
    app.log.error(error, "No se pudo interpretar el snapshot guardado");
    return null;
  }
}

function emitEvent(spaceId: number, repoId: number, type: string, reference: string, payload: unknown): void {
  const createdAt = new Date().toISOString();
  const result = sqlite.prepare(
    "INSERT INTO events (repo_id, type, reference, payload, created_at, seen) VALUES (?, ?, ?, ?, ?, 0)",
  ).run(repoId, type, reference, JSON.stringify(payload), createdAt);
  const event: StoredEvent = { id: Number(result.lastInsertRowid), spaceId, repoId, type, reference, payload, createdAt, seen: false };
  for (const stream of streams) if (stream.spaceId === spaceId) stream.send(event);
}

function collectEvents(spaceId: number, repoId: number, previous: RepositorySnapshot | null, current: RepositorySnapshot): void {
  if (!previous) return;
  const oldPulls = new Map(previous.pullRequests.map((pull) => [pull.number, pull]));
  const newPulls = new Map(current.pullRequests.map((pull) => [pull.number, pull]));
  for (const pull of current.pullRequests) {
    const old = oldPulls.get(pull.number);
    if (!old) emitEvent(spaceId, repoId, "pr_new", String(pull.number), { title: pull.title, url: pull.url, author: pull.author?.login });
    else {
      if (pull.ci === "FAILURE" && old.ci !== "FAILURE") emitEvent(spaceId, repoId, "ci_failure", String(pull.number), { title: pull.title, url: pull.url, author: pull.author?.login });
      if (pull.reviewDecision !== old.reviewDecision && ["APPROVED", "CHANGES_REQUESTED"].includes(pull.reviewDecision ?? "")) {
        emitEvent(spaceId, repoId, pull.reviewDecision === "APPROVED" ? "pr_approved" : "pr_changes_requested", String(pull.number), { title: pull.title, url: pull.url, author: pull.author?.login });
      }
    }
  }
  for (const pull of previous.pullRequests) {
    if (!newPulls.has(pull.number)) {
      const closedPull = current.closedPullRequests.find((item) => item.number === pull.number);
      const branch = current.branches.find((item) => item.name === pull.headRefName);
      emitEvent(
        spaceId,
        repoId,
        closedPull?.mergedAt || branch?.associatedPullRequests.some((item) => item.number === pull.number && item.state === "MERGED") ? "pr_merged" : "pr_closed",
        String(pull.number),
        { title: pull.title, url: pull.url, author: pull.author?.login },
      );
    }
  }
  const previousStale = new Set(previous.branches.filter((branch) => branch.staleReason).map((branch) => branch.name));
  for (const branch of current.branches) {
    if (branch.staleReason && !previousStale.has(branch.name)) {
      emitEvent(spaceId, repoId, "branch_stale", branch.name, { reason: branch.staleReason, author: branch.lastCommitAuthor ?? undefined });
    }
  }
}

const DEFAULT_DATA_REFRESH = { enabled: true, minutes: 5 };

function getCicdBranches(spaceId: number): string[] {
  return getSetting(spaceId, "cicdBranches", DEFAULT_CICD_BRANCHES);
}

// Completa el autor de los avisos guardados antes de que se registrara, a partir de los datos del repositorio.
function backfillEventAuthors(repoId: number, previous: RepositorySnapshot | null, current: RepositorySnapshot): void {
  const authors = new Map<string, string>();
  for (const pull of previous?.pullRequests ?? []) if (pull.author?.login) authors.set(`pr:${pull.number}`, pull.author.login);
  for (const pull of current.closedPullRequests) if (pull.author?.login) authors.set(`pr:${pull.number}`, pull.author.login);
  for (const pull of current.pullRequests) if (pull.author?.login) authors.set(`pr:${pull.number}`, pull.author.login);
  for (const branch of current.branches) if (branch.lastCommitAuthor) authors.set(`branch:${branch.name}`, branch.lastCommitAuthor);
  const rows = sqlite.prepare("SELECT id, type, reference, payload FROM events WHERE repo_id = ? AND payload NOT LIKE '%\"author\"%'")
    .all(repoId) as Array<{ id: number; type: string; reference: string; payload: string }>;
  const update = sqlite.prepare("UPDATE events SET payload = ? WHERE id = ?");
  for (const row of rows) {
    const author = authors.get(`${row.type === "branch_stale" ? "branch" : "pr"}:${row.reference}`);
    if (!author) continue;
    update.run(JSON.stringify({ ...(JSON.parse(row.payload) as object), author }), row.id);
  }
}

async function syncRepo(repo: StoredRepo): Promise<void> {
  if (repo.spaceId === null) return;
  const globalStale = Number(getSetting(repo.spaceId, "globalStaleDays", 30));
  const credential = accountCredential(repo.accountId);
  if (credential.provider !== repo.provider) throw new Error("La cuenta no corresponde al proveedor del repositorio.");
  const snapshot = repo.provider === "github"
    ? await fetchRepository(repo.owner, repo.name, repo.staleDays ?? globalStale, getCicdBranches(repo.spaceId), repo.accountId === 0 ? undefined : credential)
    : await fetchBitbucketRepository(repo.owner, repo.name, repo.staleDays ?? globalStale, getCicdBranches(repo.spaceId), credential);
  if (!snapshot.remoteId) throw new Error("El proveedor no devolvió el identificador del repositorio.");
  if (repo.remoteId && repo.remoteId !== snapshot.remoteId) throw new Error("El repositorio ha cambiado de identidad; comprueba su dirección.");
  if (!repo.remoteId) db.update(repos).set({ remoteId: snapshot.remoteId }).where(eq(repos.id, repo.id)).run();
  const previous = readSnapshot(repo.id);
  collectEvents(repo.spaceId, repo.id, previous, snapshot);
  backfillEventAuthors(repo.id, previous, snapshot);
  db.insert(snapshots).values({ repoId: repo.id, data: JSON.stringify(snapshot), fetchedAt: new Date().toISOString() })
    .onConflictDoUpdate({ target: snapshots.repoId, set: { data: JSON.stringify(snapshot), fetchedAt: new Date().toISOString() } }).run();
  syncErrors.delete(repo.id);
}

async function syncAll(spaceId?: number): Promise<void> {
  if (polling) return;
  polling = true;
  try {
    const allRepos = db.select().from(repos)
      .where(spaceId === undefined ? undefined : eq(repos.spaceId, spaceId))
      .orderBy(asc(repos.position)).all();
    for (const repo of allRepos) {
      try { await syncRepo(repo); }
      catch (error) {
        recordSyncError(repo.id, error);
        app.log.error({ repo: `${repo.owner}/${repo.name}`, error }, "Error al actualizar repositorio");
      }
    }
  } finally { polling = false; }
}

const eventTypes = ["pr_new", "ci_failure", "pr_approved", "pr_changes_requested", "pr_merged", "pr_closed", "branch_stale"] as const;
const repoInput = z.object({
  owner: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/),
  name: z.string().regex(/^[A-Za-z0-9_.-]{1,100}$/),
  accountId: z.number().int().min(0).optional(),
  staleDays: z.number().int().min(1).max(3650).nullable().optional(),
});

function findSpace(param: string) {
  const id = Number(param);
  if (!Number.isSafeInteger(id) || id < 1) return undefined;
  return db.select().from(spaces).where(eq(spaces.id, id)).get();
}

app.get("/api/health", async () => ({ status: "ok" }));

app.get("/api/events/unread-count", async () => {
  const row = sqlite.prepare(
    "SELECT COUNT(*) AS count FROM events e INNER JOIN repos r ON r.id = e.repo_id INNER JOIN spaces s ON s.id = r.space_id WHERE e.seen = 0",
  ).get() as { count: number };
  return { count: row.count };
});

app.get("/api/spaces", async () => db.select().from(spaces).orderBy(asc(spaces.name)).all());

app.post("/api/spaces", async (request, reply) => {
  const parsed = z.object({
    name: z.string().trim().min(1).max(100),
    description: z.string().trim().max(500).default(""),
    jira: jiraInput.optional(),
  }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Datos del espacio no válidos." });
  if (db.select().from(spaces).where(eq(spaces.name, parsed.data.name)).get()) {
    return reply.code(409).send({ message: "Ya existe un espacio con ese nombre." });
  }
  const createdAt = new Date().toISOString();
  const result = db.insert(spaces).values({ name: parsed.data.name, description: parsed.data.description, notes: "", createdAt }).run();
  const spaceId = Number(result.lastInsertRowid);
  if (parsed.data.jira !== undefined) setSetting(spaceId, "jira", parsed.data.jira);
  const space = db.select().from(spaces).where(eq(spaces.id, spaceId)).get();
  return reply.code(201).send(space);
});

app.delete<{ Params: { spaceId: string } }>("/api/spaces/:spaceId", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });

  sqlite.transaction(() => {
    sqlite.prepare("DELETE FROM events WHERE repo_id IN (SELECT id FROM repos WHERE space_id = ?)").run(space.id);
    db.delete(spaces).where(eq(spaces.id, space.id)).run();
  })();
  return { deleted: true };
});

app.patch<{ Params: { spaceId: string } }>("/api/spaces/:spaceId", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    description: z.string().trim().max(500).optional(),
    notes: z.string().max(20_000).optional(),
    jira: jiraInput.optional(),
  }).strict().safeParse(request.body);
  if (!parsed.success || Object.keys(parsed.data ?? {}).length === 0) {
    return reply.code(400).send({ message: parsed.success ? "Indica algún dato que guardar." : parsed.error.issues[0]?.message ?? "Datos del espacio no válidos." });
  }
  if (parsed.data.name && parsed.data.name !== space.name
    && db.select().from(spaces).where(eq(spaces.name, parsed.data.name)).get()) {
    return reply.code(409).send({ message: "Ya existe un espacio con ese nombre." });
  }
  const { jira, ...spaceChanges } = parsed.data;
  if (Object.keys(spaceChanges).length > 0) {
    db.update(spaces).set(spaceChanges).where(eq(spaces.id, space.id)).run();
  }
  if (jira !== undefined) setSetting(space.id, "jira", jira);
  return db.select().from(spaces).where(eq(spaces.id, space.id)).get();
});

const noteStatus = z.enum(["todo", "progress", "done", "discard"]);
const noteFields = {
  title: z.string().trim().min(1).max(200),
  description: z.string().max(1000),
  markdown: z.string().max(200_000),
};

function findNote(spaceId: number, param: string) {
  const id = Number(param);
  if (!Number.isSafeInteger(id) || id < 1) return undefined;
  return db.select().from(notes).where(and(eq(notes.id, id), eq(notes.spaceId, spaceId))).get();
}

function resetNotePosition(note: typeof notes.$inferSelect): void {
  const others = db.select().from(notes).where(and(eq(notes.spaceId, note.spaceId), eq(notes.status, note.status)))
    .orderBy(asc(notes.position), asc(notes.createdAt), asc(notes.id)).all().filter((item) => item.id !== note.id);
  const index = others.findIndex((item) => item.createdAt > note.createdAt || (item.createdAt === note.createdAt && item.id > note.id));
  const ids = others.map((item) => item.id);
  ids.splice(index < 0 ? ids.length : index, 0, note.id);
  const update = sqlite.prepare("UPDATE notes SET position = ? WHERE id = ? AND space_id = ?");
  ids.forEach((id, position) => update.run(position, id, note.spaceId));
}

function isAutomaticallyHidden(note: typeof notes.$inferSelect, now: number): boolean {
  return (note.status === "done" || note.status === "discard") && !note.autoHideSuppressed
    && now - Date.parse(note.statusChangedAt) >= 7 * 24 * 60 * 60 * 1000;
}

function hideExpiredNotes(spaceId: number, now: number): void {
  sqlite.transaction(() => {
    const expired = db.select().from(notes).where(eq(notes.spaceId, spaceId)).all()
      .filter((note) => !note.hidden && isAutomaticallyHidden(note, now))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    for (const note of expired) {
      db.update(notes).set({ hidden: true, revision: note.revision + 1 }).where(eq(notes.id, note.id)).run();
      resetNotePosition(note);
    }
  })();
}

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/notes", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  hideExpiredNotes(space.id, Date.now());
  return db.select().from(notes).where(eq(notes.spaceId, space.id)).orderBy(asc(notes.position), asc(notes.createdAt), asc(notes.id)).all();
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/notes", { bodyLimit: 1024 * 1024 }, async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({ ...noteFields, status: noteStatus.default("todo") }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Datos de la nota no válidos." });
  const now = new Date().toISOString();
  const max = sqlite.prepare("SELECT COALESCE(MAX(position), -1) AS position FROM notes WHERE space_id = ? AND status = ?")
    .get(space.id, parsed.data.status) as { position: number };
  const result = db.insert(notes).values({ ...parsed.data, spaceId: space.id, position: max.position + 1, createdAt: now, updatedAt: now, statusChangedAt: now }).run();
  return reply.code(201).send(findNote(space.id, String(result.lastInsertRowid)));
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/notes/hide-finished", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const updated = sqlite.transaction(() => {
    const finished = db.select().from(notes).where(eq(notes.spaceId, space.id)).all()
      .filter((note) => !note.hidden && (note.status === "done" || note.status === "discard"))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    for (const note of finished) {
      db.update(notes).set({ hidden: true, revision: note.revision + 1 }).where(eq(notes.id, note.id)).run();
      resetNotePosition(note);
    }
    return finished.length;
  })();
  return { updated };
});

app.patch<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/notes/:id", { bodyLimit: 1024 * 1024 }, async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const note = findNote(space.id, request.params.id);
  if (!note) return reply.code(404).send({ message: "No se encontró la nota." });
  const parsed = z.object({
    title: noteFields.title.optional(), description: noteFields.description.optional(), markdown: noteFields.markdown.optional(),
    status: noteStatus.optional(), hidden: z.boolean().optional(), revision: z.number().int().positive(),
  }).strict().safeParse(request.body);
  if (!parsed.success || Object.keys(parsed.data).length < 2) return reply.code(400).send({ message: "Datos de la nota no válidos." });
  if (parsed.data.revision !== note.revision) return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  const { revision, ...changes } = parsed.data;
  const targetStatus = changes.status ?? note.status;
  if (changes.hidden !== undefined && targetStatus !== "done" && targetStatus !== "discard") {
    return reply.code(400).send({ message: "Solo se puede cambiar la visibilidad de notas terminadas o descartadas." });
  }
  const now = new Date().toISOString();
  const statusChanged = changes.status !== undefined && changes.status !== note.status;
  const max = statusChanged
    ? sqlite.prepare("SELECT COALESCE(MAX(position), -1) AS position FROM notes WHERE space_id = ? AND status = ?")
      .get(space.id, changes.status) as { position: number }
    : null;
  const result = sqlite.transaction(() => {
    if (changes.hidden === false && !statusChanged && !note.hidden && isAutomaticallyHidden(note, Date.parse(now))) {
      resetNotePosition(note);
    }
    const updated = db.update(notes).set({
      ...changes, updatedAt: now, revision: revision + 1,
      ...(statusChanged && max ? { statusChangedAt: now, hidden: false, autoHideSuppressed: false, position: max.position + 1 } : {}),
      ...(changes.hidden !== undefined ? { hidden: changes.hidden, autoHideSuppressed: !changes.hidden } : {}),
    }).where(and(eq(notes.id, note.id), eq(notes.spaceId, space.id), eq(notes.revision, revision))).run();
    if (updated.changes === 1 && changes.hidden === true) {
      const current = findNote(space.id, request.params.id);
      if (current) resetNotePosition(current);
    }
    return updated;
  })();
  if (result.changes !== 1) return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  return findNote(space.id, request.params.id);
});

app.post<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/notes/:id/move", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    revision: z.number().int().positive(), status: noteStatus, beforeId: z.number().int().positive().nullable(),
  }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Datos de la nota no válidos." });
  const outcome = sqlite.transaction(() => {
    const note = findNote(space.id, request.params.id);
    if (!note) return "missing";
    if (note.revision !== parsed.data.revision) return "conflict";
    const target = db.select().from(notes).where(and(eq(notes.spaceId, space.id), eq(notes.status, parsed.data.status)))
      .orderBy(asc(notes.position), asc(notes.createdAt), asc(notes.id)).all().filter((item) => item.id !== note.id);
    const index = parsed.data.beforeId === null ? target.length : target.findIndex((item) => item.id === parsed.data.beforeId);
    if (index < 0) return "invalid";
    const now = new Date().toISOString();
    const statusChanged = note.status !== parsed.data.status;
    db.update(notes).set({
      status: parsed.data.status, updatedAt: now, revision: note.revision + 1,
      ...(statusChanged ? { statusChangedAt: now, hidden: false, autoHideSuppressed: false } : {}),
    }).where(and(eq(notes.id, note.id), eq(notes.spaceId, space.id), eq(notes.revision, note.revision))).run();
    const ids = target.map((item) => item.id);
    ids.splice(index, 0, note.id);
    const update = sqlite.prepare("UPDATE notes SET position = ? WHERE id = ? AND space_id = ?");
    ids.forEach((id, position) => update.run(position, id, space.id));
    return "ok";
  })();
  if (outcome === "missing") return reply.code(404).send({ message: "No se encontró la nota." });
  if (outcome === "conflict") return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  if (outcome === "invalid") return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  return findNote(space.id, request.params.id);
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/notes/delete-selected", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    notes: z.array(z.object({ id: z.number().int().positive(), revision: z.number().int().positive() }).strict()).min(1),
  }).strict().safeParse(request.body);
  if (!parsed.success || new Set(parsed.data.notes.map((note) => note.id)).size !== parsed.data.notes.length) {
    return reply.code(400).send({ message: "Datos de la nota no válidos." });
  }
  const outcome = sqlite.transaction(() => {
    for (const selected of parsed.data.notes) {
      const note = findNote(space.id, String(selected.id));
      if (!note) return "missing";
      if (note.revision !== selected.revision) return "conflict";
    }
    const remove = sqlite.prepare("DELETE FROM notes WHERE id = ? AND space_id = ? AND revision = ?");
    for (const note of parsed.data.notes) {
      if (remove.run(note.id, space.id, note.revision).changes !== 1) throw new Error("No se pudo eliminar la nota seleccionada.");
    }
    return "ok";
  })();
  if (outcome === "missing") return reply.code(404).send({ message: "No se encontró la nota." });
  if (outcome === "conflict") return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  return { deleted: parsed.data.notes.length };
});

app.delete<{ Params: { spaceId: string; id: string }; Querystring: { revision?: string } }>("/api/spaces/:spaceId/notes/:id", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const note = findNote(space.id, request.params.id);
  if (!note) return reply.code(404).send({ message: "No se encontró la nota." });
  const revision = Number(request.query.revision);
  if (!Number.isSafeInteger(revision) || revision < 1) return reply.code(400).send({ message: "Datos de la nota no válidos." });
  const result = db.delete(notes).where(and(eq(notes.id, note.id), eq(notes.spaceId, space.id), eq(notes.revision, revision))).run();
  if (result.changes !== 1) return reply.code(409).send({ message: "La nota ha cambiado. Recárgala antes de guardar." });
  return { deleted: true };
});

app.get("/api/auth", async () => {
  const source = tokenSource();
  const fallback = () => {
    const account = listAccounts().find((item) => item.id !== 0 && item.connected);
    return account ? { connected: true, source: "stored" as const, user: { login: account.login, avatar_url: account.avatarUrl } } : null;
  };
  if (!source) return fallback() ?? { connected: false, source };
  try {
    const user = await currentUser();
    return { connected: true, source, user };
  } catch (error) {
    return fallback() ?? { connected: false, source: tokenSource(), error: error instanceof Error ? error.message : "Error de autenticación." };
  }
});

const tokenInput = z.object({ token: z.string().trim().regex(/^[A-Za-z0-9_]{20,255}$/, "El token no tiene un formato válido.") });

app.post("/api/auth/token", async (request, reply) => {
  if (tokenSource() === "env") return reply.code(409).send({ message: "La conexión se define con GITHUB_TOKEN en el archivo .env." });
  const parsed = tokenInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Token no válido." });
  const user = await connectWithToken(parsed.data.token);
  void syncAll();
  return { connected: true, user };
});

app.post("/api/auth/logout", async (_request, reply) => {
  if (tokenSource() === "env") return reply.code(409).send({ message: "La conexión se define con GITHUB_TOKEN en el archivo .env; quítalo y reinicia para desconectar." });
  clearToken();
  return { connected: false };
});

const accountInput = z.object({
  provider: z.enum(["github", "bitbucket"]),
  label: z.string().trim().min(1).max(100),
  token: z.string().trim().min(1).max(1000),
  email: z.string().trim().max(254).pipe(z.email()).optional(),
}).strict().refine(({ provider, email }) => provider === "bitbucket" || email === undefined);

app.get("/api/accounts", async () => listAccounts());
app.get<{ Params: { id: string } }>("/api/accounts/:id/details", async (request, reply) => {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id) || id < 0) return reply.code(400).send({ message: "Cuenta no válida." });
  return accountDetails(id);
});
app.post("/api/accounts", async (request, reply) => {
  const parsed = accountInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Datos de la cuenta no válidos." });
  const account = await saveAccount(parsed.data.provider, parsed.data.label, parsed.data.token, undefined, parsed.data.email);
  void syncAll();
  return reply.code(201).send(account);
});
app.put<{ Params: { id: string } }>("/api/accounts/:id", async (request, reply) => {
  const parsed = accountInput.safeParse(request.body);
  const id = Number(request.params.id);
  if (!parsed.success || !Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ message: "Datos de la cuenta no válidos." });
  const account = await saveAccount(parsed.data.provider, parsed.data.label, parsed.data.token, id, parsed.data.email);
  void syncAll();
  return account;
});
app.delete<{ Params: { id: string } }>("/api/accounts/:id", async (request, reply) => {
  const id = Number(request.params.id);
  if (!Number.isSafeInteger(id) || id < 1) return reply.code(400).send({ message: "Cuenta no válida." });
  deleteAccount(id);
  return { deleted: true };
});

app.get<{ Querystring: { accountId?: string } }>("/api/catalog", async (request, reply) => {
  const id = request.query.accountId === undefined ? 0 : Number(request.query.accountId);
  if (!Number.isSafeInteger(id) || id < 0) return reply.code(400).send({ message: "Cuenta no válida." });
  const credential = accountCredential(id);
  if (credential.provider === "github") {
    const [user, repositories] = await Promise.all([currentUser(credential), listUserRepositories(credential)]);
    return { user, repositories, tokensUrl: "https://github.com/settings/tokens", provider: "github" };
  }
  const [user, items] = await Promise.all([currentBitbucketUser(credential), listBitbucketRepositories(credential)]);
  const repositories = items.map((item) => ({
    full_name: item.fullName, owner: item.workspace, avatar_url: item.avatarUrl ?? "", private: item.private,
    html_url: item.url, description: item.description, language: item.language, stars: null, fork: null, archived: null, pushed_at: null,
  }));
  return { user, repositories, tokensUrl: "https://id.atlassian.com/manage-profile/security/api-tokens", provider: "bitbucket" };
});

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/repos", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const allRepos = db.select().from(repos).where(eq(repos.spaceId, space.id)).orderBy(asc(repos.position)).all();
  const unread = sqlite.prepare("SELECT repo_id, COUNT(*) AS count FROM events WHERE seen = 0 AND repo_id IN (SELECT id FROM repos WHERE space_id = ?) GROUP BY repo_id").all(space.id) as Array<{ repo_id: number; count: number }>;
  const counts = new Map(unread.map((row) => [row.repo_id, row.count]));
  return allRepos.map((repo) => ({
    ...repo,
    snapshot: readSnapshot(repo.id),
    syncError: syncErrors.get(repo.id)?.message ?? null,
    syncErrorStatus: syncErrors.get(repo.id)?.statusCode ?? null,
    unreadEvents: counts.get(repo.id) ?? 0,
    fetchedAt: db.select().from(snapshots).where(eq(snapshots.repoId, repo.id)).get()?.fetchedAt ?? null,
  }));
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/repos", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = repoInput.safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Indica un repositorio válido con formato owner/repo." });
  const { owner, name, staleDays, accountId = 0 } = parsed.data;
  const credential = accountCredential(accountId);
  const duplicate = sqlite.prepare("SELECT id FROM repos WHERE space_id = ? AND provider = ? AND lower(owner) = lower(?) AND lower(name) = lower(?)")
    .get(space.id, credential.provider, owner, name);
  if (duplicate) return reply.code(409).send({ message: "Este repositorio ya está en el espacio." });
  const remoteId = credential.provider === "github" ? await checkRepository(owner, name, credential)
    : await checkBitbucketRepository(owner, name, credential);
  if (db.select({ id: repos.id }).from(repos).where(and(eq(repos.spaceId, space.id), eq(repos.provider, credential.provider), eq(repos.remoteId, remoteId))).get()) {
    return reply.code(409).send({ message: "Este repositorio ya está en el espacio." });
  }
  const max = sqlite.prepare("SELECT COALESCE(MAX(position), -1) AS position FROM repos WHERE space_id = ?").get(space.id) as { position: number };
  db.insert(repos).values({ spaceId: space.id, owner, name, provider: credential.provider, accountId, remoteId, position: max.position + 1, staleDays: staleDays ?? null, source: "manual" })
    .onConflictDoNothing().run();
  const repo = db.select().from(repos).where(and(eq(repos.spaceId, space.id), eq(repos.provider, credential.provider), eq(repos.owner, owner), eq(repos.name, name))).get();
  if (repo) {
    try { await syncRepo(repo); }
    catch (error) {
      recordSyncError(repo.id, error);
      app.log.error({ repo: `${owner}/${name}`, error }, "Error al actualizar repositorio");
    }
  }
  return reply.code(201).send({ added: true });
});

app.delete<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/repos/:id", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const id = Number(request.params.id);
  const repo = db.select().from(repos).where(and(eq(repos.id, id), eq(repos.spaceId, space.id))).get();
  if (!repo) return reply.code(404).send({ message: "No se encontró el repositorio." });
  db.delete(repos).where(and(eq(repos.id, id), eq(repos.spaceId, space.id))).run();
  syncErrors.delete(id);
  return { deleted: true };
});

const jiraInput = z.object({
  baseUrl: z.string().trim().max(300).refine((value) => {
    if (!value) return true;
    try { return ["http:", "https:"].includes(new URL(value).protocol); } catch { return false; }
  }, "La URL de Jira debe empezar por http:// o https://").transform((value) => {
    if (!value) return "";
    const url = new URL(value);
    return `${url.origin}${url.pathname.replace(/\/+$/, "").replace(/\/browse$/i, "")}`;
  }),
  patterns: z.array(z.string().trim().regex(/^[A-Za-z][A-Za-z0-9_]{0,29}$/, "Cada patrón debe ser una clave de proyecto, por ejemplo PROJ."))
    .max(30).transform((list) => [...new Set(list.map((item) => item.toUpperCase()))]),
});

app.patch<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/repos/:id", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    muted: z.boolean().optional(),
    accountId: z.number().int().min(0).optional(),
    staleDays: z.number().int().min(1).max(3650).nullable().optional(),
    collapsed: z.boolean().optional(),
    collapsedSections: z.strictObject({
      pulls: z.boolean(), working: z.boolean(), stale: z.boolean(), protected: z.boolean(),
    }).partial().refine((sections) => Object.keys(sections).length > 0).optional(),
  }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Ajustes de repositorio no válidos." });
  if (Object.keys(parsed.data).length === 0) return reply.code(400).send({ message: "Ajustes de repositorio no válidos." });
  const changes = parsed.data;
  if (changes.accountId !== undefined) {
    const repo = db.select().from(repos).where(and(eq(repos.id, Number(request.params.id)), eq(repos.spaceId, space.id))).get();
    if (!repo) return reply.code(404).send({ message: "No se encontró el repositorio." });
    const credential = accountCredential(changes.accountId);
    if (credential.provider !== repo.provider) return reply.code(400).send({ message: "La cuenta no corresponde al proveedor del repositorio." });
    const remoteId = repo.provider === "github" ? await checkRepository(repo.owner, repo.name, credential)
      : await checkBitbucketRepository(repo.owner, repo.name, credential);
    if (repo.remoteId && repo.remoteId !== remoteId) return reply.code(409).send({ message: "La cuenta accede a otro repositorio con el mismo nombre." });
  }
  const result = db.update(repos).set({
    ...(changes.muted !== undefined ? { muted: changes.muted } : {}),
    ...(changes.accountId !== undefined ? { accountId: changes.accountId } : {}),
    ...(changes.staleDays !== undefined ? { staleDays: changes.staleDays } : {}),
    ...(changes.collapsed !== undefined ? { collapsed: changes.collapsed } : {}),
    ...(changes.collapsedSections !== undefined ? {
      collapsedSections: sql`json_patch(${repos.collapsedSections}, ${JSON.stringify(changes.collapsedSections)})`,
    } : {}),
  }).where(and(eq(repos.id, Number(request.params.id)), eq(repos.spaceId, space.id))).run();
  if (!result.changes) return reply.code(404).send({ message: "No se encontró el repositorio." });
  if (changes.staleDays !== undefined || changes.accountId !== undefined) {
    const repo = db.select().from(repos).where(and(eq(repos.id, Number(request.params.id)), eq(repos.spaceId, space.id))).get();
    if (repo) {
      try { await syncRepo(repo); }
      catch (error) {
        recordSyncError(repo.id, error);
        app.log.error({ repo: `${repo.owner}/${repo.name}`, error }, "Error al actualizar repositorio");
      }
    }
  }
  return { updated: true };
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/repos/reorder", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({ ids: z.array(z.number().int()).max(500) }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Orden de repositorios no válido." });
  const allIds = db.select({ id: repos.id }).from(repos).where(eq(repos.spaceId, space.id)).all().map(({ id }) => id);
  if (parsed.data.ids.length !== allIds.length || new Set(parsed.data.ids).size !== allIds.length || parsed.data.ids.some((id) => !allIds.includes(id))) {
    return reply.code(400).send({ message: "El orden debe incluir cada repositorio exactamente una vez." });
  }
  const update = sqlite.prepare("UPDATE repos SET position = ? WHERE id = ? AND space_id = ?");
  const transaction = sqlite.transaction((ids: number[]) => ids.forEach((id, index) => update.run(index, id, space.id)));
  transaction(parsed.data.ids);
  return { updated: true };
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/refresh", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  void syncAll(space.id);
  return { refreshing: true };
});

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/settings", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  return {
    ...getSetting(space.id, "notifications", { types: Object.fromEntries(eventTypes.map((type) => [type, true])), sound: true }),
    notificationTone: getSetting(space.id, "notificationTone", "classic"),
    globalStaleDays: getSetting(space.id, "globalStaleDays", 30),
    filters: getSetting(space.id, "filters", { author: "", ci: "all", review: "all", search: "" }),
    doNotDisturbUntil: getSetting(space.id, "doNotDisturbUntil", null as string | null),
    jira: getSetting(space.id, "jira", { baseUrl: "", patterns: [] as string[] }),
    cicdBranches: getCicdBranches(space.id),
    dataRefresh: getSetting(space.id, "dataRefresh", DEFAULT_DATA_REFRESH),
  };
});

app.patch<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/settings", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    types: z.record(z.string(), z.boolean()).optional(), sound: z.boolean().optional(),
    notificationTone: z.enum(["classic", "soft", "chime"]).optional(),
    jira: jiraInput.optional(),
    globalStaleDays: z.number().int().min(1).max(3650).optional(),
    filters: z.object({ author: z.string().max(100), ci: z.enum(["all", "failing", "passing"]), review: z.enum(["all", "approved", "changes_requested"]), search: z.string().max(200) }).optional(),
    doNotDisturbUntil: z.string().datetime().nullable().optional(),
    dataRefresh: z.object({ enabled: z.boolean(), minutes: z.number().int().min(1).max(1440) }).strict().optional(),
    cicdBranches: z.array(z.string().trim().regex(/^[A-Za-z0-9._\/*?-]{1,100}$/, "Cada patrón de rama solo admite letras, números, . _ - / y comodines * ?."))
      .max(50).transform((list) => [...new Set(list)]).optional(),
  }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Ajustes no válidos." });
  const { globalStaleDays, filters, doNotDisturbUntil, types, sound, notificationTone, jira, cicdBranches, dataRefresh } = parsed.data;
  if (dataRefresh !== undefined) setSetting(space.id, "dataRefresh", dataRefresh);
  if (jira !== undefined) setSetting(space.id, "jira", jira);
  if (notificationTone !== undefined) setSetting(space.id, "notificationTone", notificationTone);
  if (cicdBranches !== undefined) setSetting(space.id, "cicdBranches", cicdBranches);
  if (types !== undefined || sound !== undefined) setSetting(space.id, "notifications", {
    ...getSetting(space.id, "notifications", { types: Object.fromEntries(eventTypes.map((type) => [type, true])), sound: true }),
    ...(types !== undefined ? { types } : {}),
    ...(sound !== undefined ? { sound } : {}),
  });
  if (globalStaleDays !== undefined) setSetting(space.id, "globalStaleDays", globalStaleDays);
  if (filters !== undefined) setSetting(space.id, "filters", filters);
  if (doNotDisturbUntil !== undefined) setSetting(space.id, "doNotDisturbUntil", doNotDisturbUntil);
  if (globalStaleDays !== undefined || cicdBranches !== undefined) void syncAll(space.id);
  return { saved: true };
});

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/events", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const after = Number((request.query as { after?: string }).after ?? 0);
  const rows = sqlite.prepare("SELECT e.* FROM events e INNER JOIN repos r ON r.id = e.repo_id WHERE r.space_id = ? AND e.id > ? ORDER BY e.id ASC LIMIT 500").all(space.id, after) as Array<{
    id: number; repo_id: number; type: string; reference: string; payload: string; created_at: string; seen: number;
  }>;
  return rows.map((row) => ({
    id: row.id, spaceId: space.id, repoId: row.repo_id, type: row.type, reference: row.reference,
    payload: JSON.parse(row.payload) as unknown, createdAt: row.created_at, seen: Boolean(row.seen),
  }));
});

app.post<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/events/:id/seen", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  sqlite.prepare("UPDATE events SET seen = 1 WHERE id = ? AND repo_id IN (SELECT id FROM repos WHERE space_id = ?)").run(Number(request.params.id), space.id);
  return { seen: true };
});

app.delete<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/events/seen", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  sqlite.prepare("DELETE FROM events WHERE seen = 1 AND repo_id IN (SELECT id FROM repos WHERE space_id = ?)").run(space.id);
  return { deleted: true };
});

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/events/stream", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const requestedId = request.headers["last-event-id"];
  const lastId = requestedId === undefined
    ? Number((sqlite.prepare("SELECT COALESCE(MAX(e.id), 0) AS id FROM events e INNER JOIN repos r ON r.id = e.repo_id WHERE r.space_id = ?").get(space.id) as { id: number }).id)
    : Number(requestedId);
  reply.hijack();
  const response = reply.raw;
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  response.write("retry: 3000\n\n");
  if (requestedId === undefined) response.write(`id: ${lastId}\nevent: checkpoint\ndata: {}\n\n`);
  const prior = sqlite.prepare("SELECT e.* FROM events e INNER JOIN repos r ON r.id = e.repo_id WHERE r.space_id = ? AND e.id > ? ORDER BY e.id ASC LIMIT 500").all(space.id, lastId) as Array<{
    id: number; repo_id: number; type: string; reference: string; payload: string; created_at: string; seen: number;
  }>;
  for (const row of prior) {
    response.write(`id: ${row.id}\nevent: repo-board\ndata: ${JSON.stringify({
      id: row.id, spaceId: space.id, repoId: row.repo_id, type: row.type, reference: row.reference,
      payload: JSON.parse(row.payload) as unknown, createdAt: row.created_at, seen: Boolean(row.seen),
    })}\n\n`);
  }
  const send = (event: StoredEvent) => response.write(`id: ${event.id}\nevent: repo-board\ndata: ${JSON.stringify(event)}\n\n`);
  const stream = { spaceId: space.id, send };
  streams.add(stream);
  const heartbeat = setInterval(() => response.write(": heartbeat\n\n"), 25_000);
  request.raw.on("close", () => { streams.delete(stream); clearInterval(heartbeat); });
});

app.delete<{ Params: { spaceId: string; id: string }; Querystring: { name?: string } }>("/api/spaces/:spaceId/repos/:id/branches", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const repo = db.select().from(repos).where(and(eq(repos.id, Number(request.params.id)), eq(repos.spaceId, space.id))).get();
  if (!repo) return reply.code(404).send({ message: "No se encontró el repositorio." });
  const branchName = request.query.name;
  if (!branchName) return reply.code(400).send({ message: "Indica la rama a borrar." });
  await syncRepo(repo);
  const current = readSnapshot(repo.id);
  if (current?.protectionAvailable === false) return reply.code(403).send({ message: "No se pudieron consultar las protecciones de Bitbucket; no se puede borrar la rama." });
  const branch = current?.branches.find((item) => item.name === branchName);
  if (isCicdBranch(branchName, current?.defaultBranch ?? "", getCicdBranches(space.id))) {
    return reply.code(400).send({ message: "Las ramas protegidas y la rama principal no se pueden borrar." });
  }
  if (!branch || !branch.staleReason || branch.protected) {
    return reply.code(400).send({ message: "Solo se pueden borrar ramas obsoletas que no estén protegidas ni sean la rama principal." });
  }
  const credential = accountCredential(repo.accountId);
  if (credential.provider !== repo.provider) return reply.code(400).send({ message: "La cuenta no corresponde al proveedor del repositorio." });
  if (repo.provider === "github") await deleteBranch(repo.owner, repo.name, branchName, repo.accountId === 0 ? undefined : credential);
  else await deleteBitbucketBranch(repo.owner, repo.name, branchName, credential);
  await syncRepo(repo);
  return { deleted: true };
});

const sourceNameInput = z.string().trim().min(1, "Indica un nombre para la fuente.").max(100);
const gridConfigInput = z.object({
  sort: z.object({ column: z.string().max(200), dir: z.enum(["asc", "desc"]) }).strict().nullable(),
  hidden: z.array(z.string().max(200)).max(500),
  order: z.array(z.string()).max(500).optional(),
}).strict();

function findSource(spaceId: number, param: string) {
  const id = Number(param);
  if (!Number.isSafeInteger(id) || id < 1) return undefined;
  return db.select().from(dataSources).where(and(eq(dataSources.id, id), eq(dataSources.spaceId, spaceId))).get();
}

app.get<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/data-sources", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  return db.select().from(dataSources).where(eq(dataSources.spaceId, space.id)).orderBy(asc(dataSources.position), asc(dataSources.id)).all();
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/data-sources", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({
    name: sourceNameInput,
    address: z.string().trim().min(1, "Indica la dirección de la fuente.").max(600),
    type: z.enum(["file", "link"]).optional(),
    accountId: z.number().int().min(0).optional(),
    // "start" inserta al principio; un id inserta justo antes de esa fuente; si se omite, va al final.
    insertBefore: z.union([z.literal("start"), z.number().int()]).optional(),
  }).strict().safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: parsed.error.issues[0]?.message ?? "Datos de la fuente no válidos." });
  if (db.select().from(dataSources).where(and(eq(dataSources.spaceId, space.id), eq(dataSources.name, parsed.data.name))).get()) {
    return reply.code(409).send({ message: "Ya existe una fuente con ese nombre." });
  }
  let accountId = parsed.data.accountId;
  if (accountId === undefined) {
    const address = parsed.data.address;
    let provider: "github" | "bitbucket" | undefined;
    let repositoryAddress = false;
    if (/^https?:\/\//i.test(address)) {
      let host: string;
      try { host = new URL(address).hostname; } catch { return reply.code(422).send({ message: "La URL no es válida." }); }
      provider = ["github.com", "www.github.com", "raw.githubusercontent.com"].includes(host) ? "github"
        : host === "bitbucket.org" ? "bitbucket" : undefined;
      repositoryAddress = Boolean(provider);
    } else if (!/^(?:file:|[A-Za-z]:[\\/]|[\\/]|\.{1,2}[\\/])/i.test(address)) {
      repositoryAddress = true;
    }
    if (repositoryAddress) {
      const candidates = listAccounts().filter((account) => account.connected && (!provider || account.provider === provider));
      if (candidates.length > 1) return reply.code(422).send({ message: "Selecciona la cuenta que tiene acceso a esta fuente." });
      if (candidates.length === 1) accountId = candidates[0].id;
    }
  }
  const credential = accountId === undefined ? undefined : accountCredential(accountId);
  let located;
  if (parsed.data.type === "link") {
    located = await locateMarkdownSource(parsed.data.address, credential);
  } else {
    const file = await locateSource(parsed.data.address, credential);
    parseTable(file.format, file.text);
    located = file;
  }
  const max = sqlite.prepare("SELECT COALESCE(MAX(position), -1) AS position FROM data_sources WHERE space_id = ?").get(space.id) as { position: number };
  const result = db.insert(dataSources).values({
    spaceId: space.id, name: parsed.data.name, kind: located.kind, accountId: located.kind === "github" || located.kind === "bitbucket" ? accountId ?? 0 : 0, owner: located.owner, repo: located.repo, path: located.path,
    ref: located.ref, format: located.format, position: max.position + 1, autoRefresh: located.format !== "md", createdAt: new Date().toISOString(),
  }).run();
  const newId = Number(result.lastInsertRowid);
  const { insertBefore } = parsed.data;
  if (insertBefore !== undefined) {
    const ids = db.select({ id: dataSources.id }).from(dataSources).where(eq(dataSources.spaceId, space.id))
      .orderBy(asc(dataSources.position), asc(dataSources.id)).all().map(({ id }) => id).filter((id) => id !== newId);
    const index = insertBefore === "start" ? 0 : ids.indexOf(insertBefore);
    ids.splice(index < 0 ? ids.length : index, 0, newId);
    const update = sqlite.prepare("UPDATE data_sources SET position = ? WHERE id = ? AND space_id = ?");
    sqlite.transaction(() => ids.forEach((id, position) => update.run(position, id, space.id)))();
  }
  return reply.code(201).send(db.select().from(dataSources).where(eq(dataSources.id, newId)).get());
});

app.post<{ Params: { spaceId: string } }>("/api/spaces/:spaceId/data-sources/reorder", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const parsed = z.object({ ids: z.array(z.number().int()).max(500) }).safeParse(request.body);
  if (!parsed.success) return reply.code(400).send({ message: "Orden de fuentes no válido." });
  const allIds = db.select({ id: dataSources.id }).from(dataSources).where(eq(dataSources.spaceId, space.id)).all().map(({ id }) => id);
  if (parsed.data.ids.length !== allIds.length || new Set(parsed.data.ids).size !== allIds.length || parsed.data.ids.some((id) => !allIds.includes(id))) {
    return reply.code(400).send({ message: "El orden debe incluir cada fuente exactamente una vez." });
  }
  const update = sqlite.prepare("UPDATE data_sources SET position = ? WHERE id = ? AND space_id = ?");
  sqlite.transaction((ids: number[]) => ids.forEach((id, index) => update.run(index, id, space.id)))(parsed.data.ids);
  return { updated: true };
});

app.patch<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/data-sources/:id", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const source = findSource(space.id, request.params.id);
  if (!source) return reply.code(404).send({ message: "No se encontró la fuente." });
  const parsed = z.object({
    name: sourceNameInput.optional(),
    gridConfig: gridConfigInput.optional(),
    autoRefresh: z.boolean().optional(),
    refreshMinutes: z.number().int().min(1).max(1440).nullable().optional(),
  }).strict().safeParse(request.body);
  if (!parsed.success || Object.keys(parsed.data).length === 0) {
    return reply.code(400).send({ message: parsed.success ? "Indica algún dato que guardar." : parsed.error.issues[0]?.message ?? "Datos de la fuente no válidos." });
  }
  if (parsed.data.name && parsed.data.name !== source.name
    && db.select().from(dataSources).where(and(eq(dataSources.spaceId, space.id), eq(dataSources.name, parsed.data.name))).get()) {
    return reply.code(409).send({ message: "Ya existe una fuente con ese nombre." });
  }
  db.update(dataSources).set(parsed.data).where(eq(dataSources.id, source.id)).run();
  return db.select().from(dataSources).where(eq(dataSources.id, source.id)).get();
});

app.delete<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/data-sources/:id", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const source = findSource(space.id, request.params.id);
  if (!source) return reply.code(404).send({ message: "No se encontró la fuente." });
  db.delete(dataSources).where(eq(dataSources.id, source.id)).run();
  return { deleted: true };
});

app.get<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/data-sources/:id/doc", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const source = findSource(space.id, request.params.id);
  if (!source) return reply.code(404).send({ message: "No se encontró la fuente." });
  if (source.kind === "link") return reply.code(400).send({ message: "Un enlace web no tiene documentación de fuente." });
  if (source.format === "md") {
    const markdown = await loadSourceText({ ...source, kind: source.kind }, source.kind === "github" || source.kind === "bitbucket" ? accountCredential(source.accountId) : undefined);
    if (markdown === null) return reply.code(404).send({ message: "El archivo Markdown ya no existe en su ubicación." });
    return { markdown };
  }
  return { markdown: await loadSourceDoc({ ...source, kind: source.kind }, source.kind === "github" || source.kind === "bitbucket" ? accountCredential(source.accountId) : undefined) };
});

app.get<{ Params: { spaceId: string; id: string } }>("/api/spaces/:spaceId/data-sources/:id/data", async (request, reply) => {
  const space = findSpace(request.params.spaceId);
  if (!space) return reply.code(404).send({ message: "No se encontró el espacio." });
  const source = findSource(space.id, request.params.id);
  if (!source) return reply.code(404).send({ message: "No se encontró la fuente." });
  if (source.kind === "link" || source.format === "link" || source.format === "md") return reply.code(400).send({ message: "Esta fuente no contiene una tabla de datos." });
  const text = await loadSourceText({ ...source, kind: source.kind }, source.kind === "github" || source.kind === "bitbucket" ? accountCredential(source.accountId) : undefined);
  if (text === null) return reply.code(404).send({ message: source.kind === "github" ? "El archivo ya no existe en GitHub en esa ruta." : "El archivo ya no existe en su ubicación." });
  return { ...parseTable(source.format, text), fetchedAt: new Date().toISOString() };
});

app.setErrorHandler((error, request, reply) => {
  const message = error instanceof Error ? error.message : "Error interno del servidor.";
  const statusCode = error instanceof Error ? (error as Error & { statusCode?: number }).statusCode : undefined;
  const status = statusCode ?? 500;
  if (status >= 500) request.log.error(error);
  reply.code(status).send({ message });
});

const port = Number(process.env.API_PORT ?? 3000);
await app.listen({ host: process.env.API_HOST ?? "127.0.0.1", port });
app.log.info(`API Repo Board escuchando en ${port}`);
void syncAll();
setInterval(() => void syncAll(), 60_000).unref();
