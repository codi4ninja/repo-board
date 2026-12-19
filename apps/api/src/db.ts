import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { asc, eq } from "drizzle-orm";
import { dataSources, repos, spaceSettings, spaces } from "./schema.js";

export const dataDir = resolve(fileURLToPath(new URL("../../..", import.meta.url)), process.env.DATA_DIR || "./data");
mkdirSync(dataDir, { recursive: true });

const sqlite = new Database(join(dataDir, "repo-board.sqlite"));
sqlite.pragma("journal_mode = DELETE");
sqlite.pragma("foreign_keys = ON");
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS spaces (
    id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS repos (
    id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
    owner TEXT NOT NULL, name TEXT NOT NULL,
    position INTEGER NOT NULL DEFAULT 0, stale_days INTEGER, muted INTEGER NOT NULL DEFAULT 0,
    collapsed INTEGER NOT NULL DEFAULT 0, collapsed_sections TEXT NOT NULL DEFAULT '{}',
    source TEXT NOT NULL DEFAULT 'manual', UNIQUE(space_id, owner, name)
  );
  CREATE TABLE IF NOT EXISTS snapshots (repo_id INTEGER PRIMARY KEY REFERENCES repos(id) ON DELETE CASCADE, data TEXT NOT NULL, fetched_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, repo_id INTEGER NOT NULL, type TEXT NOT NULL, reference TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS space_settings (
    space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    key TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(space_id, key)
  );
  CREATE TABLE IF NOT EXISTS auth (id INTEGER PRIMARY KEY CHECK(id = 1), token TEXT NOT NULL, scopes TEXT NOT NULL, updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT, provider TEXT NOT NULL CHECK(provider IN ('github', 'bitbucket')),
    label TEXT NOT NULL, login TEXT NOT NULL, avatar_url TEXT NOT NULL, token TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS data_sources (
    id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'github', owner TEXT NOT NULL, repo TEXT NOT NULL, path TEXT NOT NULL, ref TEXT,
    format TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, auto_refresh INTEGER NOT NULL DEFAULT 1, refresh_minutes INTEGER,
    grid_config TEXT NOT NULL DEFAULT '{"sort":null,"hidden":[]}', created_at TEXT NOT NULL,
    UNIQUE(space_id, name)
  );
  CREATE TABLE IF NOT EXISTS notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', markdown TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo' CHECK(status IN ('todo', 'progress', 'done', 'discard')),
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, status_changed_at TEXT NOT NULL,
    hidden INTEGER NOT NULL DEFAULT 0, auto_hide_suppressed INTEGER NOT NULL DEFAULT 0,
    position INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1
  );
  CREATE INDEX IF NOT EXISTS notes_space_id ON notes(space_id);
`);

const noteColumns = sqlite.prepare("PRAGMA table_info(notes)").all() as Array<{ name: string }>;
if (!noteColumns.some((column) => column.name === "auto_hide_suppressed")) {
  sqlite.exec("ALTER TABLE notes ADD COLUMN auto_hide_suppressed INTEGER NOT NULL DEFAULT 0");
}
if (!noteColumns.some((column) => column.name === "position")) {
  sqlite.transaction(() => {
    sqlite.exec("ALTER TABLE notes ADD COLUMN position INTEGER NOT NULL DEFAULT 0");
    sqlite.exec(`WITH ordered AS (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY space_id, status ORDER BY created_at, id) - 1 AS new_position FROM notes
    ) UPDATE notes SET position = (SELECT new_position FROM ordered WHERE ordered.id = notes.id)`);
  })();
}

const repoColumns = sqlite.prepare("PRAGMA table_info(repos)").all() as Array<{ name: string }>;
if (!repoColumns.some((column) => column.name === "space_id")) {
  sqlite.pragma("foreign_keys = OFF");
  try {
    const migrateRepos = sqlite.transaction(() => {
      sqlite.exec(`
        CREATE TABLE repos_next (
          id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
          owner TEXT NOT NULL, name TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0,
          stale_days INTEGER, muted INTEGER NOT NULL DEFAULT 0, collapsed INTEGER NOT NULL DEFAULT 0,
          collapsed_sections TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT 'manual',
          UNIQUE(space_id, owner, name)
        );
        INSERT INTO repos_next (id, space_id, owner, name, position, stale_days, muted, source)
          SELECT id, NULL, owner, name, position, stale_days, muted, source FROM repos;
        DROP TABLE repos;
        ALTER TABLE repos_next RENAME TO repos;
      `);
    });
    migrateRepos();
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
} else {
  if (!repoColumns.some((column) => column.name === "collapsed")) {
    sqlite.exec("ALTER TABLE repos ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0");
  }
  if (!repoColumns.some((column) => column.name === "collapsed_sections")) {
    sqlite.exec("ALTER TABLE repos ADD COLUMN collapsed_sections TEXT NOT NULL DEFAULT '{}'");
  }
}

if (repoColumns.some((column) => column.name === "space_id") && repoColumns.some((column) => column.name === "jira")) {
  // Solo se recupera una configuración de repositorio si todos los del espacio coinciden.
  sqlite.exec(`
    INSERT OR IGNORE INTO space_settings (space_id, key, value)
    SELECT space_id, 'jira', MIN(jira)
    FROM repos WHERE space_id IS NOT NULL GROUP BY space_id
    HAVING COUNT(*) = COUNT(jira) AND COUNT(DISTINCT jira) = 1;
  `);
}

const currentRepoColumns = sqlite.prepare("PRAGMA table_info(repos)").all() as Array<{ name: string }>;
if (!currentRepoColumns.some((column) => column.name === "account_id")) {
  sqlite.pragma("foreign_keys = OFF");
  try {
    sqlite.transaction(() => {
      sqlite.exec(`
        CREATE TABLE repos_next (
          id INTEGER PRIMARY KEY AUTOINCREMENT, space_id INTEGER REFERENCES spaces(id) ON DELETE CASCADE,
          owner TEXT NOT NULL, name TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'github',
          account_id INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL DEFAULT 0,
          stale_days INTEGER, muted INTEGER NOT NULL DEFAULT 0, collapsed INTEGER NOT NULL DEFAULT 0,
          collapsed_sections TEXT NOT NULL DEFAULT '{}', source TEXT NOT NULL DEFAULT 'manual',
          UNIQUE(space_id, provider, owner, name)
        );
        INSERT INTO repos_next (id, space_id, owner, name, position, stale_days, muted, collapsed, collapsed_sections, source)
          SELECT id, space_id, owner, name, position, stale_days, muted, collapsed, collapsed_sections, source FROM repos;
        DROP TABLE repos;
        ALTER TABLE repos_next RENAME TO repos;
      `);
    })();
  } finally {
    sqlite.pragma("foreign_keys = ON");
  }
  const migratedRepoColumns = sqlite.prepare("PRAGMA table_info(repos)").all() as Array<{ name: string }>;
  if (!migratedRepoColumns.some((column) => column.name === "remote_id")) {
    sqlite.exec("ALTER TABLE repos ADD COLUMN remote_id TEXT");
  }
  sqlite.exec("CREATE UNIQUE INDEX IF NOT EXISTS repos_space_provider_remote_id ON repos(space_id, provider, remote_id) WHERE remote_id IS NOT NULL");
}

const dataSourceColumns = sqlite.prepare("PRAGMA table_info(data_sources)").all() as Array<{ name: string }>;
if (!dataSourceColumns.some((column) => column.name === "kind")) {
  sqlite.exec("ALTER TABLE data_sources ADD COLUMN kind TEXT NOT NULL DEFAULT 'github'");
}
if (!dataSourceColumns.some((column) => column.name === "auto_refresh")) {
  sqlite.exec("ALTER TABLE data_sources ADD COLUMN auto_refresh INTEGER NOT NULL DEFAULT 1");
}
if (!dataSourceColumns.some((column) => column.name === "refresh_minutes")) {
  sqlite.exec("ALTER TABLE data_sources ADD COLUMN refresh_minutes INTEGER");
}
if (!dataSourceColumns.some((column) => column.name === "account_id")) {
  sqlite.exec("ALTER TABLE data_sources ADD COLUMN account_id INTEGER NOT NULL DEFAULT 0");
}

export const db = drizzle(sqlite);
export { sqlite, repos, spaces, spaceSettings, dataSources, eq, asc };

// Los tokens de la versión anterior (OAuth App) no son compatibles con la GitHub App: se descartan para forzar un nuevo login.
const authColumns = sqlite.prepare("PRAGMA table_info(auth)").all() as Array<{ name: string }>;
if (!authColumns.some((column) => column.name === "refresh_token")) {
  sqlite.exec("DELETE FROM auth; ALTER TABLE auth ADD COLUMN refresh_token TEXT; ALTER TABLE auth ADD COLUMN expires_at TEXT;");
}


