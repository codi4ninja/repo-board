import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { closestCenter, DndContext, KeyboardSensor, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection, type DragEndEvent } from "@dnd-kit/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { ChevronDown, ChevronLeft, ChevronRight, Circle, CircleCheck, CircleX, Clock3, Columns3, Download, Eye, EyeOff, List, ListChecks, LoaderCircle, Maximize2, Minimize2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { api } from "./api";
import { getLanguage, t, tf, type Message } from "./i18n";
import { isFinishedStatus, isHidden, sortNotes, statuses, visibleNotes, type Note, type NoteSortDirection, type NoteSortField, type Status } from "./notes-model";
import { notesExport } from "./notes-export";
import "./notes.css";

const NotesEditor = lazy(() => import("./NotesEditor"));
type NoteInput = Pick<Note, "title" | "description" | "markdown">;
type SelectedNote = Pick<Note, "id" | "revision">;
type Notify = (message: string, tone?: "info" | "success" | "error") => void;
const labels: Record<Status, Message> = { todo: "Pendiente", progress: "En curso", done: "Hecho", discard: "Descartado" };
const statusIcons = { todo: Circle, progress: Clock3, done: CircleCheck, discard: CircleX };
const collisionDetection: CollisionDetection = (args) => {
  const collisions = args.pointerCoordinates ? pointerWithin(args) : closestCenter(args);
  if (!args.pointerCoordinates) return collisions.filter((collision) => collision.id !== args.active.id);
  const notes = collisions.filter((collision) => String(collision.id).startsWith("note:"));
  return notes.length ? notes : collisions;
};

function NoteMarkdown({ markdown }: { markdown: string }) {
  return <ReactMarkdown remarkPlugins={[remarkGfm]} components={{
    a: ({ href, children }) => /^https?:\/\//i.test(href ?? "") ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <span>{children}</span>,
    img: ({ alt }) => <span className="doc-image-alt">{alt}</span>,
  }}>{markdown}</ReactMarkdown>;
}

function NoteCard({ note, hidden, busy, list = false, onOpen, onEdit, onToggleHidden }: {
  note: Note; hidden: boolean; busy: boolean; list?: boolean;
  onOpen: () => void; onEdit: () => void; onToggleHidden: () => void;
}) {
  const id = `note:${note.id}`;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({ id, disabled: busy || list });
  const { setNodeRef: setDropNodeRef, isOver } = useDroppable({ id, disabled: list, data: { status: note.status, noteId: note.id } });
  return <article ref={(element) => { setNodeRef(element); setDropNodeRef(element); }} className={`note-card${list ? ` note-card-list status-${note.status}` : ""}${isDragging ? " dragging" : ""}${isOver && !isDragging ? " drop-target" : ""}`}
    style={transform ? { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)` } : undefined}>
    {!list && <button ref={setActivatorNodeRef} type="button" className="note-drag" {...listeners} {...attributes} title={t("Arrastrar nota")} aria-label={`${t("Arrastrar nota")}: ${note.title}`} />}
    <div className="note-card-header">
      <button type="button" className="note-title" onClick={onOpen} aria-label={`${t("Abrir nota")}: ${note.title}`}>{note.title}</button>
      <button type="button" className="icon-button tiny" onClick={onEdit} aria-label={`${t("Editar nota")}: ${note.title}`}><Pencil size={14} aria-hidden="true" /></button>
    </div>
    {note.description && <p className="note-description">{note.description}</p>}
    <div className="note-card-meta">
      <time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleDateString(getLanguage())}</time>
      {list && <span className="note-list-status">{t(labels[note.status])}</span>}
      {isFinishedStatus(note.status) && <button type="button" className="icon-button tiny note-visibility" disabled={busy} onClick={onToggleHidden}
        aria-label={`${t(hidden ? "Mostrar nota" : "Ocultar nota")}: ${note.title}`} title={t(hidden ? "Mostrar nota" : "Ocultar nota")}>
        {hidden ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
      </button>}
    </div>
  </article>;
}

function Column({ status, notes, now, expanded, busy, onToggle, onOpen, onEdit, onToggleHidden }: {
  status: Status; notes: Note[]; now: number; expanded: boolean; busy: boolean;
  onToggle: () => void; onOpen: (note: Note) => void; onEdit: (note: Note) => void; onToggleHidden: (note: Note, hidden: boolean) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return <section ref={setNodeRef} className={`notes-column status-${status}${expanded ? "" : " collapsed"}${isOver ? " over" : ""}`} aria-label={t(labels[status])}>
    <header><h2>{t(labels[status])}</h2>
      <button type="button" className="icon-button tiny notes-column-toggle" onClick={onToggle} aria-expanded={expanded}
        aria-label={`${t(expanded ? "Plegar" : "Desplegar")}: ${t(labels[status])}`} title={t(expanded ? "Plegar" : "Desplegar")}>
        {expanded ? <ChevronLeft size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}
      </button>
      <span className="notes-count">{notes.length}</span>
    </header>
    {expanded && <div className="notes-column-cards">
      {notes.length === 0 && <p className="notes-empty">{t("Sin notas")}</p>}
      {notes.map((note) => {
        const hidden = isHidden(note, now);
        return <NoteCard key={note.id} note={note} hidden={hidden}
          busy={busy} onOpen={() => onOpen(note)} onEdit={() => onEdit(note)}
          onToggleHidden={() => onToggleHidden(note, !hidden)} />;
      })}
    </div>}
  </section>;
}

function NoteDialog({ note, mode: dialogMode, dark, pending, error, leaveGuard, onSave, onDelete, onClose }: {
  note: Note | null; mode: "view" | "edit" | "new"; dark: boolean; pending: boolean; error: string;
  leaveGuard: RefObject<((action: () => void) => void) | null>;
  onSave: (input: NoteInput) => void; onDelete: () => void; onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const initial = useRef<NoteInput>({ title: note?.title ?? "", description: note?.description ?? "", markdown: note?.markdown ?? "" });
  const [input, setInput] = useState(initial.current);
  const [overlayContainer, setOverlayContainer] = useState<HTMLDialogElement | null>(null);
  const [mode, setMode] = useState<"visual" | "markdown">("visual");
  const [editorError, setEditorError] = useState(false);
  const [editorMaximized, setEditorMaximized] = useState(false);
  const [contentExpanded, setContentExpanded] = useState(() => Boolean(note?.markdown.trim()));
  const [editorOpened, setEditorOpened] = useState(() => Boolean(note?.markdown.trim()));
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const discardAction = useRef<(() => void) | null>(null);
  const editable = dialogMode !== "view";
  const StatusIcon = note ? statusIcons[note.status] : null;
  const dirty = editable && (input.title !== initial.current.title || input.description !== initial.current.description || input.markdown !== initial.current.markdown);
  useLayoutEffect(() => {
    const guard = (action: () => void) => {
      if (pending || discardAction.current) return;
      if (!dirty) action();
      else { discardAction.current = action; setConfirmDiscard(true); }
    };
    leaveGuard.current = guard;
    return () => { if (leaveGuard.current === guard) leaveGuard.current = null; };
  }, [dirty, pending, leaveGuard]);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    setOverlayContainer(element);
    return () => { if (element?.open) element.close(); };
  }, []);
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (dirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function close() {
    leaveGuard.current?.(onClose);
  }
  function respondToDiscard(discard: boolean) {
    const action = discardAction.current;
    discardAction.current = null;
    setConfirmDiscard(false);
    if (discard) action?.();
  }
  return <dialog ref={dialog} className={`space-picker note-dialog${editable ? " note-dialog-edit" : ""}${editable && !contentExpanded ? " note-dialog-compact" : ""}${editorMaximized ? " note-editor-maximized" : ""}`} aria-labelledby="note-dialog-title"
    onCancel={(event) => { event.preventDefault(); if (editorMaximized) setEditorMaximized(false); else close(); }}>
    <form className="space-picker-content" onSubmit={(event) => { event.preventDefault(); if (editable) onSave(input); }}>
      <div className="panel-heading" hidden={editorMaximized}><div className="note-dialog-heading">
        <h2 id="note-dialog-title">{dialogMode === "view" ? note?.title : t(dialogMode === "edit" ? "Editar nota" : "Nueva nota")}</h2>
        {dialogMode === "view" && note && StatusIcon && <div className="note-detail-meta">
          <time dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString(getLanguage())}</time>
          <span className={`note-detail-status status-${note.status}`} role="img" aria-label={t(labels[note.status])} title={t(labels[note.status])}>
            <StatusIcon size={16} aria-hidden="true" />
          </span>
        </div>}
        </div>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={close}><X size={18} /></button></div>
      <div className="note-form-content" inert={pending}>
        {dialogMode === "view" && note ? <>
          <div className="note-content-heading"><span>{t("Contenido")}</span></div>
          {note.description && <blockquote className="note-detail-description" tabIndex={0} aria-label={t("Descripción")}>{note.description}</blockquote>}
          <div className="doc-content note-detail-markdown"><NoteMarkdown markdown={note.markdown} /></div>
        </> : <>
          <label hidden={editorMaximized}>{t("Título")}<input autoFocus required maxLength={200} value={input.title} onChange={(event) => setInput({ ...input, title: event.target.value })} /></label>
          <label hidden={editorMaximized}>{t("Descripción")}<textarea rows={3} maxLength={1000} value={input.description} onChange={(event) => setInput({ ...input, description: event.target.value })} /></label>
          {note && <time hidden={editorMaximized} dateTime={note.createdAt}>{new Date(note.createdAt).toLocaleString(getLanguage())}</time>}
          <div className={`note-editor-area${editorMaximized ? " maximized" : ""}`}>
          <div className="note-content-heading">
            {editorMaximized ? <span>{t("Contenido")}</span> :
              <button type="button" className="note-content-toggle" aria-expanded={contentExpanded} aria-controls="note-editor-body"
                aria-label={`${t(contentExpanded ? "Plegar" : "Desplegar")}: ${t("Contenido")}`}
                onClick={() => { if (!contentExpanded) setEditorOpened(true); setContentExpanded((value) => !value); }}>
                {contentExpanded ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronRight size={16} aria-hidden="true" />}{t("Contenido")}
              </button>}
            {contentExpanded && <div className="note-modes">
            <button type="button" aria-pressed={mode === "visual"} onClick={() => { setEditorError(false); setMode("visual"); }}>{t("Visual")}</button>
            <button type="button" aria-pressed={mode === "markdown"} onClick={() => setMode("markdown")}>Markdown</button>
            <button type="button" className="note-editor-maximize" aria-label={t(editorMaximized ? "Restaurar el editor" : "Maximizar el editor")}
              title={t(editorMaximized ? "Restaurar el editor" : "Maximizar el editor")} aria-pressed={editorMaximized} onClick={() => setEditorMaximized((value) => !value)}>
              {editorMaximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
            </button>
          </div>}</div>
          <div id="note-editor-body" className="note-editor-body" hidden={!contentExpanded}>
          {editorError && <p className="callout error" role="alert">{t("El contenido no se puede mostrar en modo visual. Usa Markdown para corregirlo.")}</p>}
          {editorOpened && (mode === "markdown" ? <textarea className="note-markdown" aria-label="Markdown" maxLength={200_000} value={input.markdown}
            onChange={(event) => setInput({ ...input, markdown: event.target.value })} /> :
            overlayContainer && <Suspense fallback={<LoaderCircle className="spin" />}><NotesEditor markdown={input.markdown} dark={dark} overlayContainer={overlayContainer}
              onChange={(markdown) => setInput((value) => ({ ...value, markdown }))}
              onError={() => { setEditorError(true); setMode("markdown"); }} /></Suspense>)}
          </div>
          </div>
        </>}
        {error && <p className="callout error" role="alert">{error}</p>}
      </div>
      <div className="modal-actions" hidden={editorMaximized}>
        {dialogMode === "view" ? <button type="button" className="button soft" onClick={close}>{t("Cerrar")}</button> : <>
          {note && <button type="button" className="button danger note-delete" disabled={pending}
            onClick={() => { if (window.confirm(t("¿Eliminar esta nota definitivamente?"))) leaveGuard.current?.(onDelete); }}><Trash2 size={16} /> {t("Eliminar nota")}</button>}
          {dirty && <span className="note-unsaved">{t("Cambios sin guardar")}</span>}
          <button type="button" className="button soft" disabled={pending} onClick={close}>{t("Cancelar")}</button>
          <button type="submit" className="button primary notes-primary" disabled={pending || !input.title.trim()}>{t("Guardar")}</button>
        </>}
      </div>
    </form>
    {confirmDiscard && <dialog className="space-picker note-discard-dialog" aria-labelledby="note-discard-title" aria-describedby="note-discard-message"
      ref={(element) => { if (element && !element.open) element.showModal(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); respondToDiscard(false); } }}
      onCancel={(event) => { event.preventDefault(); event.stopPropagation(); respondToDiscard(false); }}>
      <div className="space-picker-content">
        <div className="panel-heading"><h2 id="note-discard-title">{t("Cambios sin guardar")}</h2></div>
        <p id="note-discard-message">{t("¿Descartar los cambios sin guardar?")}</p>
        <div className="modal-actions">
          <button type="button" className="button soft" autoFocus onClick={() => respondToDiscard(false)}>{t("Cancelar")}</button>
          <button type="button" className="button danger" onClick={() => respondToDiscard(true)}>{t("Descartar cambios")}</button>
        </div>
      </div>
    </dialog>}
  </dialog>;
}

export function NotesBoardPage({ spaceId, dark, notify, leaveGuard }: { spaceId: number; dark: boolean; notify: Notify; leaveGuard: RefObject<((action: () => void) => void) | null> }) {
  const queryClient = useQueryClient();
  const key = ["notes", spaceId];
  const base = `/api/spaces/${spaceId}/notes`;
  const notesQuery = useQuery({ queryKey: key, queryFn: () => api<Note[]>(base), refetchInterval: 60_000 });
  const [search, setSearch] = useState("");
  const [now, setNow] = useState(Date.now);
  const [showHidden, setShowHidden] = useState(false);
  const [listView, setListView] = useState(false);
  const [sortField, setSortField] = useState<NoteSortField>("date");
  const [sortDirection, setSortDirection] = useState<NoteSortDirection>("desc");
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Map<number, number>>(() => new Map());
  const [deleteSelection, setDeleteSelection] = useState<SelectedNote[] | null>(null);
  const [bulkError, setBulkError] = useState("");
  const [columnExpanded, setColumnExpanded] = useState<Partial<Record<Status, boolean>>>({});
  const [searchExpanded, setSearchExpanded] = useState<Partial<Record<Status, boolean>>>({});
  const [dialog, setDialog] = useState<Note | "new" | null>(null);
  const [dialogMode, setDialogMode] = useState<"view" | "edit">("view");
  const [dialogError, setDialogError] = useState("");
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }), useSensor(KeyboardSensor));
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!notesQuery.data) return;
    const hasProgress = notesQuery.data.some((note) => note.status === "progress");
    setColumnExpanded((current) => current.progress === undefined ? { ...current, progress: hasProgress } : current);
  }, [notesQuery.data]);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });
  const move = useMutation({
    mutationFn: ({ note, status, beforeId }: { note: Note; status: Status; beforeId: number | null; expand: boolean }) => api<Note>(`${base}/${note.id}/move`, {
      method: "POST", body: JSON.stringify({ status, beforeId, revision: note.revision }),
    }),
    onSuccess: (_note, variables) => {
      if (variables.expand) {
        setColumnExpanded((current) => ({ ...current, [variables.status]: true }));
        setSearchExpanded((current) => ({ ...current, [variables.status]: true }));
      }
      return invalidate();
    },
    onError: (error) => { notify(error.message, "error"); void invalidate(); },
  });
  const visibility = useMutation({
    mutationFn: ({ note, hidden }: { note: Note; hidden: boolean }) => api<Note>(`${base}/${note.id}`, {
      method: "PATCH", body: JSON.stringify({ hidden, revision: note.revision }),
    }),
    onSuccess: invalidate,
    onError: (error) => { notify(error.message, "error"); void invalidate(); },
  });
  const save = useMutation({
    mutationFn: (input: NoteInput) => dialog === "new" ? api<Note>(base, { method: "POST", body: JSON.stringify(input) }) :
      api<Note>(`${base}/${dialog && dialog.id}`, { method: "PATCH", body: JSON.stringify({ ...input, revision: dialog && dialog.revision }) }),
    onSuccess: () => { setDialog(null); setDialogError(""); return invalidate(); },
    onError: (error) => { setDialogError(error.message); void invalidate(); },
  });
  const remove = useMutation({
    mutationFn: (note: Note) => api(`${base}/${note.id}?revision=${note.revision}`, { method: "DELETE" }),
    onSuccess: () => { setDialog(null); setDialogError(""); return invalidate(); },
    onError: (error) => { setDialogError(error.message); void invalidate(); },
  });
  const removeSelected = useMutation({
    mutationFn: (notes: SelectedNote[]) => api<{ deleted: number }>(`${base}/delete-selected`, {
      method: "POST", body: JSON.stringify({ notes }),
    }),
    onSuccess: (result) => {
      setDeleteSelection(null);
      setSelected(new Map());
      setSelecting(false);
      setBulkError("");
      notify(tf("Notas eliminadas: {count}", { count: result.deleted }), "success");
      return invalidate();
    },
    onError: (error) => { setBulkError(error.message); void invalidate(); },
  });
  const visible = useMemo(() => visibleNotes(notesQuery.data ?? [], search, showHidden, now), [notesQuery.data, search, showHidden, now]);
  const language = getLanguage();
  const listNotes = useMemo(() => sortNotes(visible, sortField, sortDirection, language), [visible, sortField, sortDirection, language]);
  const selectedNotes = listNotes.filter((note) => selected.has(note.id));
  function exportSelected() {
    try {
      const file = notesExport(selectedNotes);
      const url = URL.createObjectURL(new Blob([new Uint8Array(file.data)], { type: file.type }));
      const link = document.createElement("a");
      try {
        link.href = url;
        link.download = file.filename;
        document.body.appendChild(link);
        link.click();
      } finally {
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
    } catch (error) {
      notify(tf("No se pudieron exportar las notas: {error}", { error: error instanceof Error ? error.message : String(error) }), "error");
    }
  }
  useEffect(() => {
    const visibleIds = new Set(visible.map((note) => note.id));
    setSelected((current) => {
      if ([...current.keys()].every((id) => visibleIds.has(id))) return current;
      return new Map([...current].filter(([id]) => visibleIds.has(id)));
    });
  }, [visible]);
  function isExpanded(status: Status) {
    if (search.trim()) return searchExpanded[status] ?? visible.some((note) => note.status === status);
    return columnExpanded[status] ?? (status === "todo" || (status === "progress" && Boolean(notesQuery.data?.some((note) => note.status === "progress"))));
  }
  function dragEnd(event: DragEndEvent) {
    if (!event.over || move.isPending || visibility.isPending) return;
    const allNotes = notesQuery.data ?? [];
    const note = allNotes.find((item) => `note:${item.id}` === event.active.id);
    const targetNote = allNotes.find((item) => `note:${item.id}` === event.over?.id);
    const status = targetNote?.status ?? statuses.find((item) => item === event.over?.id);
    if (!note || !status || targetNote?.id === note.id) return;
    const target = allNotes.filter((item) => item.status === status && item.id !== note.id);
    const expand = !isExpanded(status);
    let beforeId: number | null = target[0]?.id ?? null;
    if (targetNote && status === note.status) {
      const index = target.findIndex((item) => item.id === targetNote.id);
      if (index < 0) return;
      const activator = event.activatorEvent;
      const translated = event.active.rect.current.translated;
      const y = "clientY" in activator && typeof activator.clientY === "number"
        ? activator.clientY + event.delta.y
        : translated ? translated.top + translated.height / 2 : event.over.rect.top;
      beforeId = y > event.over.rect.top + event.over.rect.height / 2 ? target[index + 1]?.id ?? null : targetNote.id;
    }
    if (status === note.status) {
      const original = allNotes.filter((item) => item.status === status);
      const index = original.findIndex((item) => item.id === note.id);
      if ((original[index + 1]?.id ?? null) === beforeId) return;
    }
    move.mutate({ note, status, beforeId, expand });
  }
  return <div className="notes-board">
    <section className="toolbar notes-toolbar">
      <div className="search-field"><Search size={16} aria-hidden="true" /><input value={search} maxLength={200} aria-label={t("Buscar notas…")} placeholder={t("Buscar notas…")} onChange={(event) => { setSearch(event.target.value); setSearchExpanded({}); setSelected(new Map()); }} /></div>
      <div className="toolbar-actions">
        <button type="button" className="theme-switch notes-visibility-switch" role="switch" aria-label={t("Mostrar notas ocultas")}
          aria-checked={showHidden} title={t("Mostrar notas ocultas")} onClick={() => { setSelected(new Map()); setShowHidden((value) => !value); }}>
          <span className="theme-switch-thumb">{showHidden ? <Eye size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}</span>
        </button>
        <button type="button" className="button soft" aria-label={t(listView ? "Ver notas en columnas" : "Ver notas en lista")}
          title={t(listView ? "Ver notas en columnas" : "Ver notas en lista")} onClick={() => { setSelected(new Map()); setSelecting(false); setListView((current) => !current); }}>
          {listView ? <Columns3 size={16} aria-hidden="true" /> : <List size={16} aria-hidden="true" />}
        </button>
        <button type="button" className="button primary notes-primary" onClick={() => { setDialogError(""); setDialog("new"); }}><Plus size={16} /> {t("Nueva nota")}</button>
      </div>
    </section>
    {listView && <div className="notes-list-controls">
      <div className="notes-list-actions">
        <button type="button" className="button soft" aria-pressed={selecting} onClick={() => { setSelected(new Map()); setSelecting((value) => !value); }}>
          <ListChecks size={16} aria-hidden="true" /> {t(selecting ? "Cancelar selección" : "Seleccionar notas")}
        </button>
        {selecting && <>
          <label className="notes-select-all"><input type="checkbox" checked={listNotes.length > 0 && selectedNotes.length === listNotes.length}
            ref={(element) => { if (element) element.indeterminate = selectedNotes.length > 0 && selectedNotes.length < listNotes.length; }}
            disabled={listNotes.length === 0 || removeSelected.isPending} onChange={(event) => {
              const checked = event.currentTarget.checked;
              setSelected((current) => {
                if (!checked) return new Map();
                return new Map(listNotes.map((note) => [note.id, current.get(note.id) ?? note.revision]));
              });
            }} /> {t("Seleccionar todas")}</label>
          <span className="notes-selection-count" aria-live="polite">{tf("Seleccionadas: {count}", { count: selectedNotes.length })}</span>
          <button type="button" className="button soft" disabled={selectedNotes.length === 0 || removeSelected.isPending} onClick={exportSelected}>
            <Download size={16} aria-hidden="true" /> {t("Exportar seleccionadas")}
          </button>
          <button type="button" className="button danger" disabled={selectedNotes.length === 0 || removeSelected.isPending} onClick={() => {
            setBulkError("");
            const visibleIds = new Set(selectedNotes.map((note) => note.id));
            setDeleteSelection([...selected].filter(([id]) => visibleIds.has(id)).map(([id, revision]) => ({ id, revision })));
          }}><Trash2 size={16} aria-hidden="true" /> {t("Eliminar seleccionadas")}</button>
        </>}
      </div>
      <div className="notes-list-sort">
      <label>{t("Ordenar por")}
        <select value={sortField} onChange={(event) => {
          const value = event.currentTarget.value;
          if (value === "date" || value === "status" || value === "title") setSortField(value);
        }}>
          <option value="date">{t("Fecha")}</option>
          <option value="status">{t("Estado")}</option>
          <option value="title">{t("Título")}</option>
        </select>
      </label>
      <select aria-label={t("Sentido de ordenación")} value={sortDirection} onChange={(event) => {
        const value = event.currentTarget.value;
        if (value === "asc" || value === "desc") setSortDirection(value);
      }}>
        <option value="asc">{t("Ascendente")}</option>
        <option value="desc">{t("Descendente")}</option>
      </select>
      </div>
    </div>}
    {notesQuery.isLoading ? <div className="empty-board"><LoaderCircle className="spin" /></div> : notesQuery.isError ?
      <div className="callout error" role="alert">{notesQuery.error.message}</div> :
      <DndContext sensors={sensors} collisionDetection={collisionDetection} onDragEnd={dragEnd}
        accessibility={{ screenReaderInstructions: { draggable: t("Pulsa espacio para mover la nota, usa las flechas y pulsa espacio para soltarla.") },
          announcements: {
            onDragStart: () => t("Arrastrar nota"),
            onDragOver: ({ over }) => { const status = statuses.find((item) => item === over?.id || item === over?.data.current?.status); return status ? t(labels[status]) : ""; },
            onDragEnd: ({ over }) => { const status = statuses.find((item) => item === over?.id || item === over?.data.current?.status); return status ? t(labels[status]) : ""; },
            onDragCancel: () => t("Cancelar"),
          } }}>{listView ? listNotes.length === 0 ? <p className="notes-empty">{t("Sin notas")}</p> :
      <ul className="notes-list">{listNotes.map((note) => {
        const hidden = isHidden(note, now);
        return <li key={note.id}>{selecting && <input className="note-select-checkbox" type="checkbox" checked={selected.has(note.id)}
          disabled={removeSelected.isPending} aria-label={tf("Seleccionar nota: {title}", { title: note.title })}
          onChange={(event) => {
            const checked = event.currentTarget.checked;
            setSelected((current) => {
              const next = new Map(current);
              if (checked) next.set(note.id, note.revision); else next.delete(note.id);
              return next;
            });
          }} />}<NoteCard note={note} hidden={hidden} list busy={move.isPending || visibility.isPending || removeSelected.isPending}
          onOpen={() => { setDialogError(""); setDialogMode("view"); setDialog(note); }}
          onEdit={() => { setDialogError(""); setDialogMode("edit"); setDialog(note); }}
          onToggleHidden={() => visibility.mutate({ note, hidden: !hidden })} /></li>;
      })}</ul> : <div className="notes-columns">
        {statuses.map((status) => <Column key={status} status={status} notes={visible.filter((note) => note.status === status)} now={now}
              expanded={isExpanded(status)} busy={move.isPending || visibility.isPending}
              onToggle={() => {
                const setExpanded = search.trim() ? setSearchExpanded : setColumnExpanded;
                setExpanded((current) => ({ ...current, [status]: !isExpanded(status) }));
              }}
              onOpen={(note) => { setDialogError(""); setDialogMode("view"); setDialog(note); }}
              onEdit={(note) => { setDialogError(""); setDialogMode("edit"); setDialog(note); }}
              onToggleHidden={(note, hidden) => visibility.mutate({ note, hidden })} />)}
      </div>}</DndContext>}
    {dialog && <NoteDialog note={dialog === "new" ? null : dialog} mode={dialog === "new" ? "new" : dialogMode} leaveGuard={leaveGuard}
          dark={dark} pending={save.isPending || remove.isPending}
      error={dialogError} onClose={() => { setDialog(null); setDialogError(""); }} onSave={(input) => save.mutate(input)}
      onDelete={() => { if (dialog !== "new") remove.mutate(dialog); }} />}
    {deleteSelection && <dialog className="space-picker note-discard-dialog" aria-labelledby="notes-bulk-delete-title" aria-describedby="notes-bulk-delete-message"
      ref={(element) => { if (element && !element.open) element.showModal(); }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (!removeSelected.isPending) setDeleteSelection(null); } }}
      onCancel={(event) => { event.preventDefault(); if (!removeSelected.isPending) setDeleteSelection(null); }}>
      <div className="space-picker-content">
        <div className="panel-heading"><h2 id="notes-bulk-delete-title">{t("Eliminar seleccionadas")}</h2></div>
        <p id="notes-bulk-delete-message">{tf("¿Eliminar definitivamente las notas seleccionadas? ({count})", { count: deleteSelection.length })}</p>
        {bulkError && <p className="callout error" role="alert">{bulkError}</p>}
        <div className="modal-actions">
          <button type="button" className="button soft" autoFocus disabled={removeSelected.isPending} onClick={() => setDeleteSelection(null)}>{t("Cancelar")}</button>
          <button type="button" className="button danger" disabled={removeSelected.isPending} onClick={() => removeSelected.mutate(deleteSelection)}>{t("Eliminar seleccionadas")}</button>
        </div>
      </div>
    </dialog>}
  </div>;
}
