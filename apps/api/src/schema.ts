import { integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const spaces = sqliteTable("spaces", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  description: text("description").notNull().default(""),
  notes: text("notes").notNull().default(""),
  createdAt: text("created_at").notNull(),
});

export const repos = sqliteTable("repos", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  spaceId: integer("space_id").references(() => spaces.id, { onDelete: "cascade" }),
  owner: text("owner").notNull(),
  name: text("name").notNull(),
  provider: text("provider").$type<"github" | "bitbucket">().notNull().default("github"),
  accountId: integer("account_id").notNull().default(0),
  remoteId: text("remote_id"),
  position: integer("position").notNull().default(0),
  staleDays: integer("stale_days"),
  muted: integer("muted", { mode: "boolean" }).notNull().default(false),
  collapsed: integer("collapsed", { mode: "boolean" }).notNull().default(false),
  collapsedSections: text("collapsed_sections", { mode: "json" })
    .$type<Partial<Record<"pulls" | "working" | "stale" | "protected", boolean>>>()
    .notNull().default({}),
  source: text("source").notNull().default("manual"),
}, (table) => [uniqueIndex("repos_space_provider_owner_name").on(table.spaceId, table.provider, table.owner, table.name)]);

export const snapshots = sqliteTable("snapshots", {
  repoId: integer("repo_id").primaryKey().references(() => repos.id, { onDelete: "cascade" }),
  data: text("data").notNull(),
  fetchedAt: text("fetched_at").notNull(),
});

export const spaceSettings = sqliteTable("space_settings", {
  spaceId: integer("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
  key: text("key").notNull(),
  value: text("value").notNull(),
}, (table) => [uniqueIndex("space_settings_space_key").on(table.spaceId, table.key)]);

export const dataSources = sqliteTable("data_sources", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  spaceId: integer("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").$type<"github" | "bitbucket" | "web" | "local" | "link">().notNull().default("github"),
  accountId: integer("account_id").notNull().default(0),
  owner: text("owner").notNull(),
  repo: text("repo").notNull(),
  path: text("path").notNull(),
  ref: text("ref"),
  format: text("format").$type<"csv" | "json" | "xml" | "rss" | "md" | "link">().notNull(),
  position: integer("position").notNull().default(0),
  autoRefresh: integer("auto_refresh", { mode: "boolean" }).notNull().default(true),
  refreshMinutes: integer("refresh_minutes"),
  gridConfig: text("grid_config", { mode: "json" })
    .$type<{ sort: { column: string; dir: "asc" | "desc" } | null; hidden: string[]; order?: string[] }>()
    .notNull().default({ sort: null, hidden: [] }),
  createdAt: text("created_at").notNull(),
}, (table) => [uniqueIndex("data_sources_space_name").on(table.spaceId, table.name)]);

export const notes = sqliteTable("notes", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  spaceId: integer("space_id").notNull().references(() => spaces.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  markdown: text("markdown").notNull().default(""),
  status: text("status").$type<"todo" | "progress" | "done" | "discard">().notNull().default("todo"),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  statusChangedAt: text("status_changed_at").notNull(),
  hidden: integer("hidden", { mode: "boolean" }).notNull().default(false),
  autoHideSuppressed: integer("auto_hide_suppressed", { mode: "boolean" }).notNull().default(false),
  position: integer("position").notNull().default(0),
  revision: integer("revision").notNull().default(1),
});

export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  repoId: integer("repo_id").notNull(),
  type: text("type").notNull(),
  reference: text("reference").notNull(),
  payload: text("payload").notNull(),
  createdAt: text("created_at").notNull(),
  seen: integer("seen", { mode: "boolean" }).notNull().default(false),
});
