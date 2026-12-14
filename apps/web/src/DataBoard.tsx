import { getLanguage, t, tf } from "./i18n";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, CircleAlert, Columns3, Database, ExternalLink,
  FileCode, FileJson, FileSpreadsheet, Globe, GripVertical, Info, LoaderCircle, Maximize2, Minimize2, Pencil, Plus, RefreshCw, Rss, Search, Trash2, X,
} from "lucide-react";
import { api } from "./api";

type SourceFormat = "csv" | "json" | "xml" | "rss" | "md" | "link";
type Cell = string | number | boolean | null;
type GridSort = { column: string; dir: "asc" | "desc" };
type GridConfig = { sort: GridSort | null; hidden: string[]; order?: string[] };
type DataSource = {
  id: number; spaceId: number; name: string; kind: "github" | "web" | "local" | "link"; owner: string; repo: string; path: string; ref: string | null;
  format: SourceFormat; position: number; autoRefresh: boolean; refreshMinutes: number | null; gridConfig: GridConfig;
};
type DataRefresh = { enabled: boolean; minutes: number };
type DataSettings = { dataRefresh?: DataRefresh };
const DEFAULT_REFRESH: DataRefresh = { enabled: true, minutes: 5 };

function useDataRefresh(spaceId: number): DataRefresh {
  const query = useQuery({ queryKey: ["settings", spaceId], queryFn: () => api<DataSettings>(`/api/spaces/${spaceId}/settings`) });
  return query.data?.dataRefresh ?? DEFAULT_REFRESH;
}

// Intervalo efectivo en minutos, o null si la fuente no se actualiza sola.
function effectiveInterval(source: DataSource, general: DataRefresh): number | null {
  if (source.kind === "link" || source.format === "md" || !general.enabled || !source.autoRefresh) return null;
  return source.refreshMinutes ?? general.minutes;
}

function dataSignature(data: SourceData): string {
  const text = JSON.stringify([data.columns, data.rows]);
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${text.length}:${(hash >>> 0).toString(16)}`;
}

// Sondea todas las fuentes según su intervalo y devuelve las que han cambiado desde la última vez que se vieron.
// La primera lectura de una fuente fija la referencia sin avisar; la fuente seleccionada se considera vista.
function useSourceChanges(spaceId: number, sources: DataSource[], selectedId: number | null, general: DataRefresh): Set<number> {
  const seenKey = `repo-board-data-seen-${spaceId}`;
  const [seen, setSeen] = useState<Record<string, string>>(() => {
    try { return JSON.parse(window.localStorage.getItem(seenKey) ?? "{}") as Record<string, string>; } catch { return {}; }
  });
  const results = useQueries({
    queries: sources.map((source) => {
      const interval = effectiveInterval(source, general);
      return {
        queryKey: ["data-source-data", spaceId, source.id],
        queryFn: () => api<SourceData>(`/api/spaces/${spaceId}/data-sources/${source.id}/data`),
        enabled: source.kind !== "link" && source.format !== "md",
        staleTime: 60_000,
        refetchInterval: interval ? interval * 60_000 : false,
        retry: false,
      };
    }),
  });

  const stamp = results.map((result) => result.dataUpdatedAt).join(",");
  const signatures = useMemo(() => {
    const map: Record<string, string> = {};
    sources.forEach((source, index) => {
      const data = results[index]?.data;
      if (data) map[String(source.id)] = dataSignature(data);
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stamp, sources]);

  useEffect(() => {
    let next = seen;
    for (const [id, signature] of Object.entries(signatures)) {
      if (next[id] === undefined || Number(id) === selectedId) {
        if (next[id] !== signature) next = { ...next, [id]: signature };
      }
    }
    if (next !== seen) {
      setSeen(next);
      window.localStorage.setItem(seenKey, JSON.stringify(next));
    }
  }, [signatures, selectedId, seen, seenKey]);

  return useMemo(
    () => new Set(sources.filter((source) => {
      const id = String(source.id);
      return signatures[id] !== undefined && seen[id] !== undefined && signatures[id] !== seen[id] && source.id !== selectedId;
    }).map((source) => source.id)),
    [sources, signatures, seen, selectedId],
  );
}

function formatSince(timestamp: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - timestamp) / 1000));
  if (seconds < 45) return t("hace unos segundos");
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return tf("hace {count} min", { count: minutes });
  const hours = Math.round(minutes / 60);
  return tf("hace {count} h", { count: hours });
}
type SourceData = { columns: string[]; rows: Cell[][]; truncated: boolean; fetchedAt: string };
type Notify = (message: string, tone?: "info" | "success" | "error") => void;

const PAGE_SIZE = 50;
const MIN_PAGE_SIZE = 5;
const formatLabels: Record<SourceFormat, string> = { csv: "CSV", json: "JSON", xml: "XML", rss: "RSS", md: "Markdown", link: "Enlace web" };

function FormatIcon({ format, size = 16 }: { format: SourceFormat; size?: number }) {
  if (format === "link") return <Globe size={size} aria-hidden="true" />;
  if (format === "csv") return <FileSpreadsheet size={size} aria-hidden="true" />;
  if (format === "json") return <FileJson size={size} aria-hidden="true" />;
  if (format === "rss") return <Rss size={size} aria-hidden="true" />;
  return <FileCode size={size} aria-hidden="true" />;
}

const isEmpty = (value: Cell) => value === null || value === "";

function toNumber(value: Cell): number {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") return Number(value);
  return Number.NaN;
}

function compareCells(a: Cell, b: Cell): number {
  const numberA = toNumber(a);
  const numberB = toNumber(b);
  if (Number.isFinite(numberA) && Number.isFinite(numberB)) return numberA - numberB;
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

function sourceUrl(source: DataSource): string | null {
  if (source.kind === "web" || source.kind === "link") return source.path;
  if (source.kind === "local") return null;
  const path = source.path.split("/").map(encodeURIComponent).join("/");
  const ref = (source.ref ?? "HEAD").split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${source.owner}/${source.repo}/blob/${ref}/${path}`;
}

function sourceOrigin(source: DataSource): string {
  if (source.kind === "local") return "Local";
  if (source.kind === "web" || source.kind === "link") { try { return new URL(source.path).hostname; } catch { return "Web"; } }
  return `${source.owner}/${source.repo}`;
}

function sourceLocation(source: DataSource): string {
  if (source.kind !== "github") return source.path;
  return `${source.owner}/${source.repo}/${source.path}${source.ref ? ` @ ${source.ref}` : ""}`;
}

// Edita un número de minutos; confirma al salir del campo o con Enter. Vacío = heredar el valor general (si se permite).
function MinutesInput({ value, placeholder, nullable, label, onCommit }: {
  value: number | null; placeholder?: string; nullable: boolean; label: string; onCommit: (value: number | null) => void;
}) {
  const [text, setText] = useState(value === null ? "" : String(value));
  useEffect(() => setText(value === null ? "" : String(value)), [value]);
  function commit() {
    const trimmed = text.trim();
    if (trimmed === "" && nullable) { if (value !== null) onCommit(null); return; }
    const parsed = Number(trimmed);
    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 1440) { if (parsed !== value) onCommit(parsed); return; }
    setText(value === null ? "" : String(value));
  }
  return <input type="number" min="1" max="1440" aria-label={label} placeholder={placeholder} value={text}
    onChange={(event) => setText(event.target.value)} onBlur={commit}
    onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commit(); } }} />;
}

export function DataSettingsDialog({ spaceId, notify, onClose }: { spaceId: number; notify: Notify; onClose: () => void }) {
  const queryClient = useQueryClient();
  const general = useDataRefresh(spaceId);
  const sourcesQuery = useQuery({ queryKey: ["data-sources", spaceId], queryFn: () => api<DataSource[]>(`/api/spaces/${spaceId}/data-sources`) });
  const sources = (sourcesQuery.data ?? []).filter((source) => source.kind !== "link" && source.format !== "md");

  const saveGeneral = useMutation({
    mutationFn: (next: DataRefresh) => api(`/api/spaces/${spaceId}/settings`, { method: "PATCH", body: JSON.stringify({ dataRefresh: next }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings", spaceId] }),
    onError: (error) => notify(tf("No se pudo guardar el ajuste: {error}", { error: error.message }), "error"),
  });
  const saveSource = useMutation({
    mutationFn: ({ source, changes }: { source: DataSource; changes: { autoRefresh?: boolean; refreshMinutes?: number | null } }) =>
      api(`/api/spaces/${spaceId}/data-sources/${source.id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["data-sources", spaceId] }),
    onError: (error) => notify(tf("No se pudo guardar el ajuste de la fuente: {error}", { error: error.message }), "error"),
  });

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="settings-modal databoard-settings" role="dialog" aria-modal="true" aria-labelledby="databoard-settings-title"
      onKeyDown={(event) => { if (event.key === "Escape") onClose(); }}>
      <div className="panel-heading">
        <div><span className="eyebrow">{t("PERSONALIZA DATABOARD")}</span><h2 id="databoard-settings-title">{t("Ajustes")}</h2></div>
        <button className="icon-button" aria-label={t("Cerrar ajustes")} autoFocus onClick={onClose}><X size={18} /></button>
      </div>
      <div className="settings-content">
        <div className="setting-block">
          <strong>{t("Actualización automática de las fuentes")}</strong>
          <small>{t("Las fuentes de datos se vuelven a leer solas mientras las tienes abiertas, como los repositorios. Cada fuente puede tener su propio intervalo.")}</small>
          <label className="check-row">
            <input type="checkbox" checked={general.enabled} onChange={(event) => saveGeneral.mutate({ ...general, enabled: event.target.checked })} />
            <span>{t("Actualizar las fuentes automáticamente")}</span>
          </label>
          <label className="setting-row">
            <span><strong>{t("Intervalo general")}</strong><small>{t("Se aplica a las fuentes que no definen el suyo.")}</small></span>
            <span className="number-setting">
              <MinutesInput value={general.minutes} nullable={false} label={t("Intervalo general en minutos")} onCommit={(minutes) => saveGeneral.mutate({ ...general, minutes: minutes ?? general.minutes })} /> min
            </span>
          </label>
        </div>

        <div className="setting-block">
          <strong>{t("Formato del intervalo")}</strong>
          <small>{t("Escribe un número entero de minutos, entre 1 y 1440 (24 horas). No se admiten unidades («5m», «1h») ni decimales («0,5»): un valor no válido vuelve al anterior.")}</small>
          <table className="refresh-examples">
            <thead><tr><th scope="col">{t("Escribes")}</th><th scope="col">{t("Se actualiza")}</th></tr></thead>
            <tbody>
              <tr><td><code>1</code></td><td>{t("cada minuto (el mínimo)")}</td></tr>
              <tr><td><code>5</code></td><td>{t("cada 5 minutos (valor por defecto)")}</td></tr>
              <tr><td><code>15</code></td><td>{t("cada cuarto de hora")}</td></tr>
              <tr><td><code>60</code></td><td>{t("cada hora")}</td></tr>
              <tr><td><code>120</code></td><td>{t("cada 2 horas")}</td></tr>
              <tr><td><code>1440</code></td><td>{t("una vez al día (el máximo)")}</td></tr>
            </tbody>
          </table>
          <small>{t("El intervalo cuenta desde la última lectura de la fuente y solo corre mientras tienes la pestaña abierta y visible. El botón de recargar lee la fuente en cualquier momento.")}</small>
        </div>

        <div className="setting-block">
          <strong>{t("Fuentes")}</strong>
          <small>{t("Deja el intervalo vacío para usar el general (")}{general.minutes} {t("min), o desmarca «Auto» para que una fuente solo se actualice a mano.")}</small>
          {sourcesQuery.isSuccess && sources.length === 0 && <p className="quiet-empty">{t("Aún no hay fuentes.")}</p>}
          <div className="managed-repos">{sources.map((source) => <div className="managed-repo source-refresh-row" key={source.id}>
            <span title={source.name}>{source.name}</span>
            <label className="source-auto">
              <input type="checkbox" aria-label={tf("Actualizar automáticamente {name}", { name: source.name })} checked={source.autoRefresh}
                onChange={(event) => saveSource.mutate({ source, changes: { autoRefresh: event.target.checked } })} />
              Auto
            </label>
            <MinutesInput value={source.refreshMinutes} nullable placeholder={`${general.minutes} min`} label={tf("Intervalo de actualización de {name} en minutos", { name: source.name })}
              onCommit={(minutes) => saveSource.mutate({ source, changes: { refreshMinutes: minutes } })} />
          </div>)}</div>
        </div>
      </div>
    </section>
  </div>;
}

export function DataBoardPage({ spaceId, notify }: { spaceId: number; notify: Notify }) {
  const queryClient = useQueryClient();
  const sourcesKey = ["data-sources", spaceId];
  const storageKey = `repo-board-data-source-${spaceId}`;
  const sourcesQuery = useQuery({ queryKey: sourcesKey, queryFn: () => api<DataSource[]>(`/api/spaces/${spaceId}/data-sources`) });
  const sources = sourcesQuery.data ?? [];
  const [selectedId, setSelectedId] = useState<number | null>(() => Number(window.localStorage.getItem(storageKey)) || null);
  const [addOpen, setAddOpen] = useState(false);
  const [maximized, setMaximized] = useState(() => window.localStorage.getItem("repo-board-data-maximized") === "1");
  function toggleMaximized() {
    setMaximized((current) => {
      window.localStorage.setItem("repo-board-data-maximized", current ? "0" : "1");
      return !current;
    });
  }
  const [editing, setEditing] = useState<DataSource | null>(null);
  const [deleting, setDeleting] = useState<DataSource | null>(null);
  const [sourceSearch, setSourceSearch] = useState("");
  const sourceNeedle = sourceSearch.trim().toLowerCase();
  const visibleSources = sourceNeedle
    ? sources.filter((source) => `${source.name} ${sourceOrigin(source)} ${sourceLocation(source)} ${source.format === "link" ? t("Enlace web") : formatLabels[source.format]}`.toLowerCase().includes(sourceNeedle))
    : sources;
  const selected = sources.find((source) => source.id === selectedId) ?? sources[0] ?? null;
  const general = useDataRefresh(spaceId);
  const changedIds = useSourceChanges(spaceId, sources, selected?.id ?? null, general);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));

  function select(id: number) {
    setSelectedId(id);
    window.localStorage.setItem(storageKey, String(id));
  }

  async function reorder(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    const from = sources.findIndex((source) => String(source.id) === event.active.id);
    const to = sources.findIndex((source) => String(source.id) === event.over?.id);
    if (from < 0 || to < 0) return;
    const sorted = arrayMove(sources, from, to);
    queryClient.setQueryData(sourcesKey, sorted);
    try { await api(`/api/spaces/${spaceId}/data-sources/reorder`, { method: "POST", body: JSON.stringify({ ids: sorted.map((source) => source.id) }) }); }
    catch (error) {
      notify(tf("No se pudo guardar el orden: {error}", { error: error instanceof Error ? error.message : t("error desconocido") }), "error");
      void queryClient.invalidateQueries({ queryKey: sourcesKey });
    }
  }

  const removeSource = useMutation({
    mutationFn: (source: DataSource) => api(`/api/spaces/${spaceId}/data-sources/${source.id}`, { method: "DELETE" }),
    onSuccess: (_result, source) => {
      void queryClient.invalidateQueries({ queryKey: sourcesKey });
      queryClient.removeQueries({ queryKey: ["data-source-data", spaceId, source.id] });
      queryClient.removeQueries({ queryKey: ["data-source-doc", spaceId, source.id] });
      notify(tf("Fuente «{name}» eliminada.", { name: source.name }), "success");
    },
    onError: (error, source) => notify(tf("No se pudo eliminar la fuente «{name}»: {error}", { name: source.name, error: error.message }), "error"),
  });

  return <div className={`databoard-layout${maximized ? " maximized" : ""}`}>
    <aside className="source-panel" aria-label={t("Fuentes de datos")}>
      <div className="source-toolbar">
        <label className="source-search">
          <Search size={15} aria-hidden="true" />
          <input type="search" aria-label={t("Buscar fuentes")} placeholder={t("Buscar fuentes…")} maxLength={100} value={sourceSearch}
            onChange={(event) => setSourceSearch(event.target.value)} />
        </label>
        <button type="button" className="button primary orange source-add" aria-label={t("Añadir fuente")} data-tooltip={t("Añadir una fuente de datos")} onClick={() => setAddOpen(true)}>
          <Plus size={16} aria-hidden="true" /> {t("Añadir")}
        </button>
      </div>
      {sourcesQuery.isLoading && <p className="source-note"><LoaderCircle className="spin" size={14} /> {t("Cargando fuentes…")}</p>}
      {sourcesQuery.isError && <p className="source-note source-note-error">{sourcesQuery.error.message}</p>}
      {sourcesQuery.isSuccess && sources.length === 0 && <p className="source-note">{t("Aún no hay fuentes. Añade un archivo de datos o un documento Markdown web.")}</p>}
      {sources.length > 0 && visibleSources.length === 0 && <p className="source-note">{t("Ninguna fuente coincide con la búsqueda.")}</p>}
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(event) => void reorder(event)}>
        <SortableContext items={visibleSources.map((source) => String(source.id))} strategy={verticalListSortingStrategy}>
          <ul className="source-list">
            {visibleSources.map((source) => <SortableSource key={source.id} source={source} active={selected?.id === source.id} changed={changedIds.has(source.id)}
              dragDisabled={Boolean(sourceNeedle)} onSelect={() => select(source.id)} onEdit={() => setEditing(source)} />)}
          </ul>
        </SortableContext>
      </DndContext>
    </aside>

    <section className="data-panel">
      {selected
        ? selected.kind === "link"
          ? <LinkPanel source={selected} maximized={maximized} onToggleMaximized={toggleMaximized} />
          : selected.format === "md"
            ? <MarkdownPanel key={selected.id} spaceId={spaceId} source={selected} maximized={maximized} onToggleMaximized={toggleMaximized} />
          : <DataGrid key={selected.id} spaceId={spaceId} source={selected} notify={notify} maximized={maximized} onToggleMaximized={toggleMaximized} />
        : <div className="data-empty"><Database size={28} aria-hidden="true" /><p>{t("Selecciona o añade una fuente para ver sus datos.")}</p></div>}
    </section>

    {addOpen && <AddSourceDialog spaceId={spaceId} sources={sources} selectedId={selected?.id ?? null} onClose={() => setAddOpen(false)}
      onAdded={(source) => {
        void queryClient.invalidateQueries({ queryKey: sourcesKey });
        select(source.id);
        setAddOpen(false);
        notify(tf("Fuente «{name}» añadida.", { name: source.name }), "success");
      }} />}

    {editing && <EditSourceDialog spaceId={spaceId} source={editing} onClose={() => setEditing(null)}
      onSaved={(source) => {
        void queryClient.invalidateQueries({ queryKey: sourcesKey });
        setEditing(null);
        notify(tf("Fuente «{name}» actualizada.", { name: source.name }), "success");
      }}
      onDelete={() => { setDeleting(editing); setEditing(null); }} />}

    {deleting && <DeleteSourceDialog source={deleting} onClose={() => setDeleting(null)}
      onConfirm={() => { removeSource.mutate(deleting); setDeleting(null); }} />}
  </div>;
}

function MarkdownPanel({ spaceId, source, maximized, onToggleMaximized }: {
  spaceId: number; source: DataSource; maximized: boolean; onToggleMaximized: () => void;
}) {
  const query = useQuery({
    queryKey: ["data-source-doc", spaceId, source.id],
    queryFn: () => api<{ markdown: string }>(`/api/spaces/${spaceId}/data-sources/${source.id}/doc`),
    staleTime: 5 * 60_000,
    retry: false,
  });
  return <>
    <div className="data-header">
      <div className="data-title">
        <span className="source-icon"><FileCode size={16} aria-hidden="true" /></span>
        <div><h2>{source.name}</h2><span className="data-location">{sourceLocation(source)}</span></div>
      </div>
      <div className="data-header-actions">
        <button type="button" className="icon-button refresh-button" aria-label={maximized ? t("Restaurar el tamaño del panel") : t("Maximizar el panel")} aria-pressed={maximized}
          data-tooltip={maximized ? t("Volver a mostrar la lista de fuentes") : t("Ocultar la lista de fuentes para ampliar el panel")} onClick={onToggleMaximized}>
          {maximized ? <Minimize2 size={22} aria-hidden="true" /> : <Maximize2 size={22} aria-hidden="true" />}
        </button>
        <a className="icon-button refresh-button" href={sourceUrl(source) ?? undefined} target="_blank" rel="noopener noreferrer"
          aria-label={t("Abrir archivo Markdown en otra ventana")} data-tooltip={t("Abrir archivo Markdown en otra ventana")}>
          <ExternalLink size={22} aria-hidden="true" />
        </a>
        <button type="button" className="icon-button refresh-button" aria-label={t("Recargar Markdown")} aria-busy={query.isFetching}
          data-tooltip={t("Recargar el archivo Markdown")} onClick={() => void query.refetch()}>
          <RefreshCw size={22} className={query.isFetching ? "spin" : undefined} aria-hidden="true" />
        </button>
      </div>
    </div>
    {query.isLoading && <div className="data-empty"><LoaderCircle className="spin" size={22} /><p>{t("Cargando Markdown…")}</p></div>}
    {query.isError && <div className="callout error data-error" role="alert"><CircleAlert size={17} /><span>{query.error.message}</span></div>}
    {query.data && <div className="doc-content markdown-panel">
      {query.data.markdown ? <MarkdownContent markdown={query.data.markdown} /> : <p>{t("El archivo Markdown está vacío.")}</p>}
    </div>}
  </>;
}

function LinkPanel({ source, maximized, onToggleMaximized }: { source: DataSource; maximized: boolean; onToggleMaximized: () => void }) {
  return <>
    <div className="data-header">
      <div className="data-title">
        <span className="source-icon"><Globe size={16} aria-hidden="true" /></span>
        <div><h2>{source.name}</h2><span className="data-location">{sourceOrigin(source)} {t("· Enlace web")}</span></div>
      </div>
      <div className="data-header-actions">
        <button type="button" className="icon-button refresh-button" aria-label={maximized ? t("Restaurar el tamaño del panel") : t("Maximizar el panel")} aria-pressed={maximized}
          data-tooltip={maximized ? t("Volver a mostrar la lista de fuentes") : t("Ocultar la lista de fuentes para ampliar el panel")} onClick={onToggleMaximized}>
          {maximized ? <Minimize2 size={22} aria-hidden="true" /> : <Maximize2 size={22} aria-hidden="true" />}
        </button>
        <a className="icon-button refresh-button" href={source.path} target="_blank" rel="noopener noreferrer"
          aria-label={t("Abrir página web en otra ventana")} data-tooltip={t("Abrir página web en otra ventana")}>
          <ExternalLink size={22} aria-hidden="true" />
        </a>
      </div>
    </div>
    <iframe key={source.id} className="link-frame" src={source.path} title={tf("Página web: {name}", { name: source.name })}
      sandbox="allow-forms allow-scripts allow-same-origin allow-popups" referrerPolicy="no-referrer" />
    <p className="source-note link-frame-note">{t("Algunas páginas no permiten mostrarse aquí. Si no aparece, ábrela en otra ventana.")}</p>
  </>;
}

function SortableSource({ source, active, changed, dragDisabled, onSelect, onEdit }: { source: DataSource; active: boolean; changed: boolean; dragDisabled: boolean; onSelect: () => void; onEdit: () => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(source.id), disabled: dragDisabled });
  const style = { transform: CSS.Transform.toString(transform && { ...transform, x: 0 }), transition, opacity: isDragging ? 0.6 : 1 };
  return <li ref={setNodeRef} style={style} className={`${active ? "active" : ""}${isDragging ? " dragging" : ""}`.trim() || undefined}>
    <button type="button" className="source-drag" aria-label={tf("Arrastrar para reordenar {name}", { name: source.name })} disabled={dragDisabled}
      data-tooltip={dragDisabled ? t("Borra la búsqueda para reordenar") : undefined} {...attributes} {...listeners}>
      <GripVertical size={15} aria-hidden="true" />
    </button>
    <button type="button" className="source-item" aria-current={active ? "true" : undefined} data-tooltip={sourceLocation(source)} onClick={onSelect}>
      <span className="source-icon">
        <FormatIcon format={source.format} />
        {changed && <span className="source-changed-dot" role="img" aria-label={t("Hay cambios nuevos en los datos")} data-tooltip={t("Hay cambios nuevos en los datos")} />}
      </span>
      <span className="source-text">
        <strong>{source.name}</strong>
        <small>{sourceOrigin(source)} · {source.format === "link" ? t("Enlace web") : formatLabels[source.format]}</small>
      </span>
    </button>
    <button type="button" className="source-remove" aria-label={tf("Editar la fuente {name}", { name: source.name })} data-tooltip={t("Editar la fuente")} onClick={onEdit}>
      <Pencil size={14} aria-hidden="true" />
    </button>
  </li>;
}

function SortableColumn({ id, column, checked, onToggle, onMove }: {
  id: number; column: string; checked: boolean; onToggle: () => void; onMove: (direction: -1 | 1) => void;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(id) });
  const style = { transform: CSS.Transform.toString(transform && { ...transform, x: 0 }), transition, opacity: isDragging ? 0.6 : 1 };
  return <div ref={setNodeRef} style={style} className="columns-option">
    <button type="button" className="source-drag column-drag" aria-label={tf("Reordenar columna {name}", { name: column })} aria-describedby="column-order-help"
      data-tooltip={t("Arrastrar o usar las flechas para reordenar")} {...listeners} onKeyDown={(event) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          onMove(event.key === "ArrowUp" ? -1 : 1);
        }
      }}>
      <GripVertical size={15} aria-hidden="true" />
    </button>
    <label>
      <input type="checkbox" checked={checked} onChange={onToggle} />
      <span title={column}>{column}</span>
    </label>
  </div>;
}

function EditSourceDialog({ spaceId, source, onClose, onSaved, onDelete }: {
  spaceId: number; source: DataSource; onClose: () => void; onSaved: (source: DataSource) => void; onDelete: () => void;
}) {
  const [name, setName] = useState(source.name);
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: () => api<DataSource>(`/api/spaces/${spaceId}/data-sources/${source.id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
    onSuccess: onSaved,
    onError: (failure) => setError(failure.message),
  });
  const close = () => { if (!save.isPending) onClose(); };
  const unchanged = name.trim() === source.name;

  return <dialog className="space-picker source-dialog" aria-labelledby="source-edit-title"
    ref={(element) => { if (element && !element.open) element.showModal(); }}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); close(); } }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <form className="space-picker-content" onSubmit={(event) => { event.preventDefault(); setError(""); if (!unchanged) save.mutate(); else onClose(); }}>
      <div className="panel-heading">
        <h2 id="source-edit-title">{t("Editar fuente")}</h2>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={close} disabled={save.isPending}><X size={18} /></button>
      </div>
      <div className="settings-content">
        <div className="form-field">
          <label htmlFor="source-edit-name">{t("Nombre")}</label>
          <input id="source-edit-name" className="space-name-input" autoFocus autoComplete="off" maxLength={100} required
            readOnly={save.isPending} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} />
        </div>
        <div className="form-field">
          <label htmlFor="source-edit-location">{source.kind === "link" ? t("Dirección web") : t("Ubicación del archivo")}</label>
          <input id="source-edit-location" className="space-name-input" readOnly value={sourceLocation(source)} aria-describedby="source-edit-location-hint" />
          <small id="source-edit-location-hint">{source.kind === "link" ? t("La dirección no se puede modificar. Para usar otra, añade una fuente nueva.") : t("La ubicación no se puede modificar. Para usar otro archivo, añade una fuente nueva.")}</small>
        </div>
        {error && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      </div>
      <div className="modal-actions source-edit-actions">
        <button type="button" className="button danger" onClick={onDelete} disabled={save.isPending}><Trash2 size={14} aria-hidden="true" /> {t("Eliminar fuente")}</button>
        <button type="button" className="button soft" onClick={close} disabled={save.isPending}>{t("Cancelar")}</button>
        <button type="submit" className="button primary orange" disabled={save.isPending || !name.trim() || unchanged}>
          {save.isPending ? <><LoaderCircle className="spin" size={15} /> {t("Guardando…")}</> : t("Guardar")}
        </button>
      </div>
    </form>
  </dialog>;
}

function DeleteSourceDialog({ source, onClose, onConfirm }: { source: DataSource; onClose: () => void; onConfirm: () => void }) {
  const [text, setText] = useState("");
  return <dialog className="space-picker branch-delete" aria-labelledby="source-delete-title"
    ref={(element) => { if (element && !element.open) element.showModal(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); onClose(); } }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <form className="space-picker-content" onSubmit={(event) => { event.preventDefault(); if (text === source.name) onConfirm(); }}>
      <div className="panel-heading">
        <h2 id="source-delete-title">{t("Eliminar fuente")}</h2>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={onClose}><X size={18} /></button>
      </div>
      <div className="settings-content">
        <p className="branch-delete-text">
          {t("Vas a eliminar la fuente")} <strong>{source.name}</strong> {t("de Databoard.")} {source.kind === "link" ? t("La página web no se modificará.") : source.format === "md" ? t("El archivo original no se modificará.") : t("El archivo original no se toca, pero se perderá la configuración de su tabla.")}
        </p>
        <div className="form-field">
          <label htmlFor="source-delete-name">{t("Escribe el nombre de la fuente para confirmar")}</label>
          <input id="source-delete-name" className="space-name-input" autoFocus autoComplete="off" spellCheck={false} placeholder={source.name}
            value={text} onChange={(event) => setText(event.target.value)} />
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button soft" onClick={onClose}>{t("Cancelar")}</button>
        <button type="submit" className="button danger" disabled={text !== source.name}><Trash2 size={14} aria-hidden="true" /> {t("Eliminar fuente")}</button>
      </div>
    </form>
  </dialog>;
}

function AddSourceDialog({ spaceId, sources, selectedId, onClose, onAdded }: {
  spaceId: number; sources: DataSource[]; selectedId: number | null; onClose: () => void; onAdded: (source: DataSource) => void;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [type, setType] = useState<"file" | "link">("file");
  const [error, setError] = useState("");
  const [placeFirst, setPlaceFirst] = useState(false);
  const [position, setPosition] = useState<string>(() => selectedId !== null && sources.some((source) => source.id === selectedId) ? String(selectedId) : "start");
  const create = useMutation({
    mutationFn: () => api<DataSource>(`/api/spaces/${spaceId}/data-sources`, {
      method: "POST",
      body: JSON.stringify({ name, address, type, ...(placeFirst ? { insertBefore: position === "start" ? "start" : Number(position) } : {}) }),
    }),
    onSuccess: onAdded,
    onError: (failure) => setError(failure.message),
  });
  const close = () => { if (!create.isPending) onClose(); };

  return <dialog className="space-picker source-dialog" aria-labelledby="source-dialog-title"
    ref={(element) => { if (element && !element.open) element.showModal(); }}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); close(); } }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <form className="space-picker-content" onSubmit={(event) => { event.preventDefault(); setError(""); create.mutate(); }}>
      <div className="panel-heading">
        <h2 id="source-dialog-title">{t("Añadir fuente")}</h2>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={close} disabled={create.isPending}><X size={18} /></button>
      </div>
      <div className="settings-content">
        <div className="form-field">
          <label htmlFor="source-type">{t("Tipo de fuente")}</label>
          <select id="source-type" className="source-position-select" value={type} disabled={create.isPending}
            onChange={(event) => { setType(event.target.value === "link" ? "link" : "file"); setError(""); }}>
            <option value="file">{t("Archivo de datos")}</option>
            <option value="link">{t("Documento Markdown (.md)")}</option>
          </select>
        </div>
        <div className="form-field">
          <label htmlFor="source-name">{t("Nombre")}</label>
          <input id="source-name" className="space-name-input" autoFocus autoComplete="off" maxLength={100} required
            placeholder={t("Ventas 2025")} readOnly={create.isPending} value={name} onChange={(event) => { setName(event.target.value); setError(""); }} />
        </div>
        <div className="form-field">
          <label htmlFor="source-address">{type === "link" ? t("URL del archivo Markdown") : t("Ubicación del archivo")}</label>
          <input id="source-address" className="space-name-input" type={type === "link" ? "url" : "text"} autoComplete="off" spellCheck={false} maxLength={600} required
            placeholder={type === "link" ? "https://ejemplo.com/documento.md" : "https://github.com/owner/repo/blob/main/datos/ventas.csv"} readOnly={create.isPending}
            value={address} onChange={(event) => { setAddress(event.target.value); setError(""); }} />
          {type === "link" ? <small>{t("Indica la URL HTTP o HTTPS de un archivo .md, incluida una URL de GitHub. Se mostrará en el lector del panel.")}</small> : <small>
            {t("Admite una URL de GitHub o")} <code>owner/repo/ruta/archivo.csv</code> {t("(con")} <code>@rama</code> {t("para otra rama), cualquier URL web (")}<code>https://…</code>{t(") o un archivo de este equipo (")}<code>C:\datos\ventas.csv</code> {t("o")} <code>./docs/ventas.csv</code>{t(", relativo a la raíz del proyecto). Formatos: CSV, JSON, XML y RSS.")}
          </small>}
        </div>
        {sources.length > 0 && <div className="form-field source-position">
          <label className="source-position-check">
            <input type="checkbox" checked={placeFirst} disabled={create.isPending} onChange={(event) => setPlaceFirst(event.target.checked)} />
            <span>{t("Añadir en una posición concreta de la lista (por defecto, al final)")}</span>
          </label>
          <select aria-label={t("Posición de la nueva fuente")} className="source-position-select" disabled={!placeFirst || create.isPending}
            value={position} onChange={(event) => setPosition(event.target.value)}>
            <option value="start">{t("Al principio de la lista")}</option>
            {sources.map((source) => <option key={source.id} value={source.id}>{t("Antes de «")}{source.name}»{source.id === selectedId ? t(" (seleccionada)") : ""}</option>)}
          </select>
        </div>}
        {error && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
      </div>
      <div className="modal-actions">
        <button type="button" className="button soft" onClick={close} disabled={create.isPending}>{t("Cancelar")}</button>
        <button type="submit" className="button primary orange" disabled={create.isPending || !name.trim() || !address.trim()}>
          {create.isPending ? <><LoaderCircle className="spin" size={15} /> {t("Comprobando…")}</> : <><Plus size={15} aria-hidden="true" /> {t("Añadir")}</>}
        </button>
      </div>
    </form>
  </dialog>;
}

// El Markdown no admite HTML crudo (react-markdown lo escapa); las imágenes se sustituyen por su texto alternativo para no lanzar peticiones externas.
function MarkdownContent({ markdown }: { markdown: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => /^https?:\/\//i.test(href ?? "") ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span className="doc-image-alt">{alt}</span>,
  }}>{markdown}</ReactMarkdown>;
}

function DocDialog({ title, markdown, onClose }: { title: string; markdown: string; onClose: () => void }) {
  return <dialog className="space-picker doc-dialog" aria-labelledby="doc-dialog-title"
    ref={(element) => { if (element && !element.open) element.showModal(); }}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); onClose(); } }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="space-picker-content">
      <div className="panel-heading">
        <span className="eyebrow" id="doc-dialog-title">{t("DOCUMENTACIÓN -")} {title}</span>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} autoFocus onClick={onClose}><X size={18} /></button>
      </div>
      <div className="doc-content">
        <MarkdownContent markdown={markdown} />
      </div>
      <div className="modal-actions">
        <button type="button" className="button soft" onClick={onClose}>{t("Cerrar")}</button>
      </div>
    </div>
  </dialog>;
}

function DataGrid({ spaceId, source, notify, maximized, onToggleMaximized }: { spaceId: number; source: DataSource; notify: Notify; maximized: boolean; onToggleMaximized: () => void }) {
  const queryClient = useQueryClient();
  const general = useDataRefresh(spaceId);
  const interval = effectiveInterval(source, general);
  const dataQuery = useQuery({
    queryKey: ["data-source-data", spaceId, source.id],
    queryFn: () => api<SourceData>(`/api/spaces/${spaceId}/data-sources/${source.id}/data`),
    staleTime: 60_000,
    retry: false,
  });
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  const data = dataQuery.data;
  const docQuery = useQuery({
    queryKey: ["data-source-doc", spaceId, source.id],
    queryFn: () => api<{ markdown: string | null }>(`/api/spaces/${spaceId}/data-sources/${source.id}/doc`),
    staleTime: 5 * 60_000,
    retry: false,
  });
  const doc = docQuery.data?.markdown ?? null;
  const [docOpen, setDocOpen] = useState(false);
  // Igual que en Repoboard: el giro acaba al completar una vuelta, así que dura siempre al menos una.
  const [spinning, setSpinning] = useState(false);
  const fetchingRef = useRef(false);
  fetchingRef.current = dataQuery.isFetching;
  useEffect(() => { if (dataQuery.isFetching) setSpinning(true); }, [dataQuery.isFetching]);
  const stopSpin = useCallback(() => { if (!fetchingRef.current) setSpinning(false); }, []);
  const [config, setConfig] = useState<GridConfig>(source.gridConfig);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const [columnsOpen, setColumnsOpen] = useState(false);
  const columnsRoot = useRef<HTMLDivElement>(null);
  const [columnsPlacement, setColumnsPlacement] = useState({ above: false, height: 340 });
  const [columnAnnouncement, setColumnAnnouncement] = useState("");
  const columnSensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const saveConfig = useMutation({
    scope: { id: `grid-config-${spaceId}-${source.id}` },
    mutationFn: (next: GridConfig) => api(`/api/spaces/${spaceId}/data-sources/${source.id}`, { method: "PATCH", body: JSON.stringify({ gridConfig: next }) }),
    onError: (error) => notify(tf("No se pudo guardar la configuración de la tabla: {error}", { error: error.message }), "error"),
  });

  function updateConfig(next: GridConfig) {
    setConfig(next);
    setPage(0);
    queryClient.setQueryData<DataSource[]>(["data-sources", spaceId], (current) =>
      current?.map((item) => item.id === source.id ? { ...item, gridConfig: next } : item));
    saveConfig.mutate(next);
  }

  useLayoutEffect(() => {
    if (!columnsOpen) return;
    function placeColumns() {
      const rect = columnsRoot.current?.getBoundingClientRect();
      if (!rect) return;
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const openAbove = below < 180 && above > below;
      setColumnsPlacement({ above: openAbove, height: Math.max(0, openAbove ? above : below) });
    }
    placeColumns();
    window.addEventListener("resize", placeColumns);
    window.addEventListener("scroll", placeColumns, true);
    return () => {
      window.removeEventListener("resize", placeColumns);
      window.removeEventListener("scroll", placeColumns, true);
    };
  }, [columnsOpen]);

  useEffect(() => {
    if (!columnsOpen) return;
    const onPointerDown = (event: PointerEvent) => { if (!columnsRoot.current?.contains(event.target as Node)) setColumnsOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setColumnsOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [columnsOpen]);

  const columns = data?.columns ?? [];
  const orderedIndexes = useMemo(() => {
    const remaining = new Set(columns.map((_, index) => index));
    const ordered: number[] = [];
    for (const column of config.order ?? []) {
      const index = columns.findIndex((name, i) => name === column && remaining.has(i));
      if (index >= 0) {
        ordered.push(index);
        remaining.delete(index);
      }
    }
    return [...ordered, ...remaining];
  }, [columns, config.order]);
  const visible = useMemo(() => {
    const hidden = new Set(config.hidden);
    const indexes = orderedIndexes.filter((index) => !hidden.has(columns[index]));
    return indexes.length > 0 ? indexes : orderedIndexes;
  }, [columns, orderedIndexes, config.hidden]);

  const rows = useMemo(() => {
    if (!data) return [];
    const needle = search.trim().toLowerCase();
    let list = needle
      ? data.rows.filter((row) => visible.some((index) => !isEmpty(row[index]) && String(row[index]).toLowerCase().includes(needle)))
      : data.rows;
    const sortIndex = config.sort ? data.columns.indexOf(config.sort.column) : -1;
    if (config.sort && sortIndex >= 0) {
      const direction = config.sort.dir === "asc" ? 1 : -1;
      list = [...list].sort((a, b) => {
        if (isEmpty(a[sortIndex])) return isEmpty(b[sortIndex]) ? 0 : 1;
        if (isEmpty(b[sortIndex])) return -1;
        return compareCells(a[sortIndex], b[sortIndex]) * direction;
      });
    }
    return list;
  }, [data, search, visible, config.sort]);

  const [pageSize, setPageSize] = useState(PAGE_SIZE);
  const pageCount = Math.max(1, Math.ceil(rows.length / pageSize));
  const currentPage = Math.min(page, pageCount - 1);
  const pageRows = rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize);

  // Ajusta las filas por página al alto disponible para que la tabla no necesite scroll vertical.
  const gridScroll = useRef<HTMLDivElement>(null);
  const hasRows = pageRows.length > 0;
  useLayoutEffect(() => {
    const element = gridScroll.current;
    if (!element || !data) return;
    function measure() {
      if (!element) return;
      const rect = element.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      // Espacio fijo bajo la tabla: pie y relleno del panel, más el margen inferior de la página.
      const panel = element.closest(".data-panel")?.getBoundingClientRect();
      const main = element.closest(".main-content");
      const reserve = (panel ? panel.bottom - rect.bottom : 60) + (main ? parseFloat(getComputedStyle(main).paddingBottom) : 70);
      const headerHeight = element.querySelector("thead")?.getBoundingClientRect().height ?? 40;
      const rowHeight = element.querySelector("tbody tr:not(:has(.data-no-rows))")?.getBoundingClientRect().height
        ?? 34 * (parseFloat(getComputedStyle(document.documentElement).fontSize) / 16);
      const available = window.innerHeight - top - Math.max(0, reserve) - headerHeight - 12;
      const next = Math.max(MIN_PAGE_SIZE, Math.min(PAGE_SIZE, Math.floor(available / rowHeight)));
      setPageSize((current) => current === next ? current : next);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [data, maximized, visible.length, hasRows]);

  function cycleSort(column: string) {
    const current = config.sort;
    const next: GridSort | null = current?.column !== column ? { column, dir: "asc" } : current.dir === "asc" ? { column, dir: "desc" } : null;
    updateConfig({ ...config, sort: next });
  }

  function toggleColumn(column: string) {
    const hidden = new Set(config.hidden);
    if (hidden.has(column)) hidden.delete(column);
    else if (visible.length > 1) hidden.add(column);
    else return;
    updateConfig({ ...config, hidden: columns.filter((name) => hidden.has(name)) });
  }

  function reorderColumns(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    const from = orderedIndexes.indexOf(Number(event.active.id));
    const to = orderedIndexes.indexOf(Number(event.over.id));
    if (from < 0 || to < 0) return;
    updateConfig({ ...config, order: arrayMove(orderedIndexes, from, to).map((index) => columns[index]) });
  }

  function moveColumn(index: number, direction: -1 | 1) {
    const from = orderedIndexes.indexOf(index);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= orderedIndexes.length) return;
    updateConfig({ ...config, order: arrayMove(orderedIndexes, from, to).map((i) => columns[i]) });
    setColumnAnnouncement(tf("{name}: posición {position} de {total}.", { name: columns[index], position: to + 1, total: orderedIndexes.length }));
  }

  return <>
    <div className="data-header">
      <div className="data-title">
        <span className="source-icon"><FormatIcon format={source.format} /></span>
        <div>
          <h2>{source.name}</h2>
          {sourceUrl(source)
            ? <a href={sourceUrl(source) ?? undefined} target="_blank" rel="noreferrer" data-tooltip={source.kind === "web" ? t("Abrir la dirección web") : t("Abrir el archivo en GitHub")}>
              {sourceLocation(source)} <ExternalLink size={12} aria-hidden="true" />
            </a>
            : <span className="data-location">{sourceLocation(source)}</span>}
        </div>
      </div>
      <div className="data-header-actions">
        {doc && <button type="button" className="icon-button refresh-button" aria-label={t("Ver la documentación de la fuente")} aria-haspopup="dialog"
          data-tooltip={t("Ver la documentación de la fuente")} onClick={() => setDocOpen(true)}>
          <Info size={22} aria-hidden="true" />
        </button>}
        <button type="button" className="icon-button refresh-button" aria-label={maximized ? t("Restaurar el tamaño de la tabla") : t("Maximizar la tabla")} aria-pressed={maximized}
          data-tooltip={maximized ? t("Volver a mostrar la lista de fuentes") : t("Ocultar la lista de fuentes para ampliar la tabla")} onClick={onToggleMaximized}>
          {maximized ? <Minimize2 size={22} aria-hidden="true" /> : <Maximize2 size={22} aria-hidden="true" />}
        </button>
        <button type="button" className="icon-button refresh-button" aria-label={t("Recargar los datos")} aria-busy={dataQuery.isFetching}
          data-tooltip={`${t("Recargar los datos de la fuente")}\n${interval ? tf("Se actualiza automáticamente cada {count} min", { count: interval }) : t("Sin actualización automática")}`}
          onAnimationIteration={stopSpin} onAnimationEnd={stopSpin}
          onClick={() => { setSpinning(true); void dataQuery.refetch(); }}>
          <RefreshCw size={22} className={spinning ? "spin" : undefined} />
        </button>
      </div>
    </div>

    {dataQuery.isLoading && <div className="data-empty"><LoaderCircle className="spin" size={22} /><p>{t("Cargando datos…")}</p></div>}
    {dataQuery.isError && !data && <div className="callout error data-error" role="alert"><CircleAlert size={17} /><span>{dataQuery.error.message}</span></div>}

    {docOpen && doc && <DocDialog title={source.name} markdown={doc} onClose={() => setDocOpen(false)} />}

    {data && <>
      <div className="data-toolbar">
        <label className="data-search">
          <Search size={16} aria-hidden="true" />
          <input type="search" aria-label={t("Buscar en la tabla")} placeholder={t("Buscar en la tabla…")} maxLength={200} value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(0); }} />
        </label>
        <div className="columns-picker" ref={columnsRoot}>
          <button type="button" className="button soft" aria-haspopup="true" aria-expanded={columnsOpen} onClick={() => setColumnsOpen((open) => !open)}>
            <Columns3 size={16} aria-hidden="true" /> {t("Columnas")} <span className="columns-count">{visible.length}/{columns.length}</span>
          </button>
          {columnsOpen && <div className={`columns-popover${columnsPlacement.above ? " columns-popover-above" : ""}`}
            style={{ maxHeight: `min(calc(340 * var(--layout-px)), ${columnsPlacement.height}px)` }} role="group" aria-label={t("Columnas visibles y orden")}>
            <p id="column-order-help" className="columns-help">{t("Arrastra o usa las flechas para reordenar.")}</p>
            <span className="columns-announcement" aria-live="polite">{columnAnnouncement}</span>
            <DndContext sensors={columnSensors} collisionDetection={closestCenter} onDragEnd={reorderColumns}>
              <SortableContext items={orderedIndexes.map(String)} strategy={verticalListSortingStrategy}>
                {orderedIndexes.map((index) => <SortableColumn key={index} id={index} column={columns[index]}
                  checked={visible.includes(index)} onToggle={() => toggleColumn(columns[index])} onMove={(direction) => moveColumn(index, direction)} />)}
              </SortableContext>
            </DndContext>
            {config.hidden.length > 0 && <button type="button" className="text-button columns-reset" onClick={() => updateConfig({ ...config, hidden: [] })}>{t("Mostrar todas")}</button>}
          </div>}
        </div>
      </div>

      <div className="data-grid-scroll" ref={gridScroll}>
        <table className="data-grid">
          <thead>
            <tr>{visible.map((index) => {
              const column = columns[index];
              const sorted = config.sort?.column === column ? config.sort.dir : null;
              return <th key={column} aria-sort={sorted === "asc" ? "ascending" : sorted === "desc" ? "descending" : "none"}>
                <button type="button" onClick={() => cycleSort(column)} data-tooltip={tf("Ordenar por {name}", { name: column })}>
                  <span>{column}</span>
                  {sorted === "asc" ? <ArrowUp size={13} aria-hidden="true" /> : sorted === "desc" ? <ArrowDown size={13} aria-hidden="true" /> : <ChevronsUpDown size={13} aria-hidden="true" className="idle" />}
                </button>
              </th>;
            })}</tr>
          </thead>
          <tbody>
            {pageRows.map((row, rowIndex) => <tr key={currentPage * pageSize + rowIndex}>
              {visible.map((index) => {
                const value = row[index];
                const text = isEmpty(value) ? "" : String(value);
                return <td key={index} title={text} className={typeof value === "number" ? "numeric" : undefined}>{text}</td>;
              })}
            </tr>)}
            {pageRows.length === 0 && <tr><td className="data-no-rows" colSpan={visible.length}>{search ? t("Ninguna fila coincide con la búsqueda.") : t("La fuente no tiene filas.")}</td></tr>}
          </tbody>
        </table>
      </div>

      <div className="data-footer">
        <span>
          {rows.length === data.rows.length ? tf("{count} filas", { count: data.rows.length.toLocaleString(getLanguage()) }) : tf("{count} de {total} filas", { count: rows.length.toLocaleString(getLanguage()), total: data.rows.length.toLocaleString(getLanguage()) })}
          {data.truncated && t(" · se muestran solo las primeras 20.000")}
          {dataQuery.dataUpdatedAt > 0 && ` · ${tf("Actualizado {age}", { age: formatSince(dataQuery.dataUpdatedAt, now) })}`}
          {` · ${interval ? tf("se actualiza cada {count} min", { count: interval }) : t("sin actualización automática")}`}
        </span>
        <div className="data-pager">
          <button type="button" className="icon-button tiny" aria-label={t("Página anterior")} disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></button>
          <span>{t("Página")} {currentPage + 1} {t("de")} {pageCount}</span>
          <button type="button" className="icon-button tiny" aria-label={t("Página siguiente")} disabled={currentPage >= pageCount - 1} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></button>
        </div>
      </div>
    </>}
  </>;
}
