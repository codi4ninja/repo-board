import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useIsMutating, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  closestCenter, DndContext, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  Activity, AlertTriangle, ArrowLeftRight, ArrowUp, Bell, BellOff, Check, CheckCheck, ChevronDown, ChevronUp, CircleAlert, CircleCheck,
  Clock3, Cog, Database, ExternalLink, GitBranch, GitMerge, GitPullRequest, GripVertical, LoaderCircle, Moon,
  NotebookPen, Pencil, Plus, RefreshCw, Search, Settings2, ShieldCheck, Sun, Trash2, Undo2, Users, X,
} from "lucide-react";
import { api } from "./api";
import { DataBoardPage, DataSettingsDialog } from "./DataBoard";
import { NotesBoardPage } from "./NotesBoard";
import { RepoBrowser, type CatalogRepository } from "./RepoBrowser";
import { AccountBadge, AccountsDialog, RepoAccountOption, type Account } from "./Accounts";
import { matchesRepoSearch, repoSearchTerms } from "./repo-search";
import { findJiraTickets, JiraLinks, type JiraSettings } from "./jira";
import { getLanguage, isLanguage, LANGUAGES, LANGUAGE_STORAGE_KEY, localizeApiError, setLanguage, staleReason, t, tf, type Language, type Message } from "./i18n";
import { version as appVersion } from "../../../electron/package.json";

type AppPage = "repoboard" | "databoard" | "notesboard";
type Theme = "light" | "dark";
type Auth = { connected: boolean; source: "env" | "stored" | null; user?: { login: string; avatar_url: string }; error?: string };
type Pull = {
  number: number; title: string; url: string; createdAt: string; updatedAt: string; isDraft: boolean;
  headRefName: string; author: { login: string; avatarUrl: string } | null;   reviewDecision: string | null;
    mergeable?: string; mergeStateStatus?: string; ci: string;
};
type Branch = {
  name: string; lastCommitAt: string | null; lastCommitAuthor?: string | null; protected: boolean; cicd?: boolean;
  staleReason: string | null; staleKind?: "merged" | "closed" | "inactive" | null;
  associatedPullRequests?: Array<{ number: number; state: string; isDraft: boolean }>;
};
type Snapshot = { owner: string; name: string; url: string; defaultBranch: string; pullRequests: Pull[]; branches: Branch[]; protectionAvailable?: boolean };
type RepoSectionId = "pulls" | "working" | "stale" | "protected";
type CollapsedSections = Partial<Record<RepoSectionId, boolean>>;
type CollapseChange = { collapsed: boolean } | { collapsedSections: CollapsedSections };
type SearchCollapse = { collapsed?: boolean; collapsedSections?: CollapsedSections };
type TemporaryCollapses = Partial<Record<number, SearchCollapse>>;
type NotificationFocus = { spaceId: number; repoId: number; collapses: TemporaryCollapses; dismissed?: boolean };
type Repo = {
  id: number; owner: string; name: string; position: number; staleDays: number | null;
  provider: "github" | "bitbucket"; accountId: number; syncError: string | null; syncErrorStatus?: number | null;
  muted: boolean; collapsed: boolean; collapsedSections: CollapsedSections;
  source: string; snapshot: Snapshot | null; unreadEvents: number; fetchedAt: string | null;
};
type EventItem = { id: number; spaceId: number; repoId: number; type: string; reference: string; payload: { title?: string; url?: string; reason?: string; author?: string }; createdAt: string; seen: boolean };
type Settings = { types: Record<string, boolean>; sound: boolean; notificationTone: NotificationTone; globalStaleDays: number; doNotDisturbUntil: string | null; jira: JiraSettings; cicdBranches: string[] };
type Catalog = { user: { login: string; avatar_url: string }; repositories: CatalogRepository[]; tokensUrl: string; provider: "github" | "bitbucket" };
type Space = { id: number; name: string; description: string; notes: string; createdAt: string };

const THEME_STORAGE_KEY = "repo-board-theme";
const fontSizes = [
  { value: 85, label: "Pequeño" },
  { value: 100, label: "Normal" },
  { value: 130, label: "Grande" },
] as const;
type ColumnLayout = { id: number; repos: Repo[] };

const notificationTones = [
  { id: "classic", label: "Clásico", notes: [660] },
  { id: "soft", label: "Suave", notes: [440] },
  { id: "chime", label: "Campanilla", notes: [523.25, 783.99] },
] as const;
type NotificationTone = (typeof notificationTones)[number]["id"];

const eventLabels = new Map<string, Message>([
  ["pr_new", "Pull request nuevo"],
  ["ci_failure", "CI fallido"],
  ["pr_approved", "PR aprobado"],
  ["pr_changes_requested", "Cambios solicitados"],
  ["pr_merged", "PR mergeado"],
  ["pr_closed", "PR cerrado"],
  ["branch_stale", "Rama obsoleta"],
]);

function eventLabel(event: EventItem): string {
  if (event.payload.title) return event.payload.title;
  if (event.payload.reason) return staleReason(event.payload.reason);
  const label = eventLabels.get(event.type);
  return label ? t(label) : event.type.replaceAll("_", " ");
}

function ThemeSelector({ theme, onChange }: { theme: Theme; onChange: (theme: Theme) => void }) {
  return (
    <div className="theme-control">
      <span>{t("Tema")}</span>
      <button type="button" className="theme-switch" role="switch" aria-label={t("Modo oscuro")} aria-checked={theme === "dark"}
        data-tooltip={theme === "dark" ? t("Activar modo claro") : t("Activar modo oscuro")}
        onClick={() => onChange(theme === "dark" ? "light" : "dark")}>
        <span className="theme-switch-thumb">{theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}</span>
      </button>
    </div>
  );
}

function LanguageSelector({ language, onChange }: { language: Language; onChange: (language: Language) => void }) {
  return <label className="profile-settings-row">
    <span>{t("Idioma")}</span>
    <select value={language} onChange={(event) => {
      const selected = event.target.value;
      if (isLanguage(selected)) onChange(selected);
      else console.error("Invalid interface language:", selected);
    }}>
      {LANGUAGES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
    </select>
  </label>;
}

function normalizeSpaceSearch(value: string): string {
  return value.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
}

function age(value: string): string {
  const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000));
  if (days === 0) return t("hoy");
  if (days === 1) return t("hace 1 día");
  if (days < 30) return tf("hace {count} días", { count: days });
  const months = Math.floor(days / 30);
  return tf(months === 1 ? "hace {count} mes" : "hace {count} meses", { count: months });
}

function reviewText(review: string | null): string {
  if (review === null) return t("Sin datos");
  if (review === "APPROVED") return t("Aprobado");
  if (review === "CHANGES_REQUESTED") return t("Cambios solicitados");
  return t("Pendiente de revisión");
}

function reviewClass(review: string | null): string {
  if (review === "APPROVED") return "success";
  if (review === "CHANGES_REQUESTED") return "danger";
  return "muted";
}

function mergeInfo(pull: Pull): { text: string; tone: string } {
  if (pull.mergeable === "UNAVAILABLE") return { text: t("Sin datos"), tone: "muted" };
  if (pull.mergeable === "CONFLICTING" || pull.mergeStateStatus === "DIRTY") return { text: t("Conflictos"), tone: "danger" };
  if (pull.mergeable !== "MERGEABLE") return { text: t("Comprobando merge"), tone: "muted" };
  if (pull.mergeStateStatus === "BEHIND") return { text: t("Rama desactualizada"), tone: "warning" };
  return { text: t("Sin conflictos"), tone: "success" };
}

function ciText(ci: string): string {
  if (ci === "UNKNOWN") return t("Sin datos");
  if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(ci)) return t("CI correcto");
  if (["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"].includes(ci)) return t("CI fallido");
  return t("CI en curso");
}

function ciClass(ci: string): string {
  if (ci === "UNKNOWN") return "muted";
  if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(ci)) return "success";
  if (["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"].includes(ci)) return "danger";
  return "warning";
}

function matchesSearch(pull: Pull, terms: string[]): boolean {
  return matchesRepoSearch(`${pull.title} ${pull.headRefName} ${pull.author?.login ?? ""} ${pull.number}`, terms);
}

function playNotificationSound(context: AudioContext, tone: NotificationTone | undefined): void {
  const { notes } = notificationTones.find((option) => option.id === tone) ?? notificationTones[0];
  const now = context.currentTime;
  notes.forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = now + index * 0.13;
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.08, start + 0.01);
    gain.gain.linearRampToValueAtTime(0, start + 0.12);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
    oscillator.start(start);
    oscillator.stop(start + 0.12);
  });
}

async function markSeen(events: EventItem[], spaceId: number): Promise<void> {
  await Promise.all(events.filter((event) => !event.seen).map((event) => api(`/api/spaces/${spaceId}/events/${event.id}/seen`, { method: "POST" })));
}

// Ancho mínimo de columna a escala base: permite 3 columnas desde ~1120 px de ventana.
const MIN_COLUMN_WIDTH = 360;

function useMasonry(repos: Repo[], layoutScale: number): { columns: ColumnLayout[]; setCardNode: (id: number, element: HTMLElement | null) => void; refresh: () => void } {
  const [dimensions, setDimensions] = useState({ width: document.documentElement.clientWidth, revision: 0 });
  const [heights, setHeights] = useState<Record<number, number>>({});
  const nodes = useRef(new Map<number, HTMLElement>());
  const cardObserver = useRef<ResizeObserver | null>(null);
  const setCardNode = useCallback((id: number, element: HTMLElement | null) => {
    const previous = nodes.current.get(id);
    if (previous) cardObserver.current?.unobserve(previous);
    if (element) {
      nodes.current.set(id, element);
      cardObserver.current?.observe(element);
    } else {
      nodes.current.delete(id);
    }
  }, []);
  const refresh = useCallback(() => {
    const next: Record<number, number> = {};
    for (const [id, element] of nodes.current) next[id] = element.getBoundingClientRect().height + 20 * layoutScale;
    setHeights(next);
  }, [layoutScale]);

  useEffect(() => {
    const observer = new ResizeObserver(() => {
      setDimensions((old) => ({ width: document.documentElement.clientWidth, revision: old.revision + 1 }));
      refresh();
    });
    cardObserver.current = observer;
    for (const node of nodes.current.values()) observer.observe(node);
    return () => {
      cardObserver.current = null;
      observer.disconnect();
    };
  }, [refresh]);

  const columns = useMemo(() => {
    const padding = window.innerWidth <= 1050 ? 44 : 60;
    const available = dimensions.width / layoutScale - padding;
    const count = Math.max(1, Math.floor((available + 20) / (MIN_COLUMN_WIDTH + 20)));
    const result = Array.from({ length: Math.min(count, Math.max(repos.length, 1)) }, (_, id) => ({ id, repos: [] as Repo[] }));
    const totals = result.map(() => 0);
    for (const repo of repos) {
      const target = totals.indexOf(Math.min(...totals));
      result[target].repos.push(repo);
      totals[target] += heights[repo.id] ?? 460 * layoutScale;
    }
    return result;
  }, [repos, dimensions, heights, layoutScale]);
  return { columns, setCardNode, refresh };
}

function App() {
  const queryClient = useQueryClient();
  const brandRef = useRef<HTMLAnchorElement>(null);
  const [showBackToTop, setShowBackToTop] = useState(() => window.scrollY > 0);
  useEffect(() => {
    const updateScroll = () => setShowBackToTop(window.scrollY > 0);
    window.addEventListener("scroll", updateScroll, { passive: true });
    updateScroll();
    return () => window.removeEventListener("scroll", updateScroll);
  }, []);
  const [language, updateLanguage] = useState<Language>(getLanguage);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  useEffect(() => {
    const syncLanguage = (event: StorageEvent) => {
      if (event.key === LANGUAGE_STORAGE_KEY || event.key === null) updateLanguage(getLanguage());
    };
    window.addEventListener("storage", syncLanguage);
    return () => window.removeEventListener("storage", syncLanguage);
  }, []);
  function changeLanguage(next: Language) {
    setLanguage(next);
    updateLanguage(next);
  }
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    return saved === "dark" || (saved === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  });
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    if (window.localStorage.getItem(THEME_STORAGE_KEY) === "system") window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);
  function changeTheme(next: Theme) {
    window.localStorage.setItem(THEME_STORAGE_KEY, next);
    setTheme(next);
  }
  const [fontSize, setFontSize] = useState(() => {
    const saved = Number(window.localStorage.getItem("repo-board-font-size"));
    if (saved === 115) return 130;
    return fontSizes.some(({ value }) => value === saved) ? saved : 100;
  });
  useLayoutEffect(() => {
    document.documentElement.style.setProperty("--font-scale", String(fontSize / 100));
  }, [fontSize]);
  const [page, setPage] = useState<AppPage>(() => {
    const stored = window.localStorage.getItem("repo-board-page");
    return stored === "databoard" || stored === "notesboard" ? stored : "repoboard";
  });
  const notesLeaveGuard = useRef<((action: () => void) => void) | null>(null);
  const changePage = useCallback((next: AppPage, afterChange?: () => void) => {
    const change = () => {
      setPage(next);
      setDataSettingsOpen(false);
      window.localStorage.setItem("repo-board-page", next);
      afterChange?.();
    };
    if (next !== page && notesLeaveGuard.current) notesLeaveGuard.current(change);
    else change();
  }, [page]);
  useEffect(() => {
    document.title = page === "databoard" ? "Data Board" : page === "notesboard" ? "Notes Board" : "Repo Board";
    document.getElementById("app-favicon")?.setAttribute("href", page === "databoard" ? "/favicon-databoard.svg" : page === "notesboard" ? "/favicon-notesboard.svg" : "/favicon.svg");
  }, [page]);
  const [notice, setNoticeText] = useState("");
  const [noticeTone, setNoticeTone] = useState<"info" | "success" | "error">("info");
  const showNotice = useCallback((message: string, tone: "info" | "success" | "error" = "info") => {
    setNoticeText(message);
    setNoticeTone(tone);
  }, []);
  const setNotice = useCallback((message: string) => showNotice(message), [showNotice]);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [repoAccountId, setRepoAccountId] = useState(0);
  const [repoStaleDays, setRepoStaleDays] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [browserOpen, setBrowserOpen] = useState(false);
  const [addError, setAddError] = useState("");
  const [adding, setAdding] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [eventPanel, setEventPanel] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRoot = useRef<HTMLDivElement>(null);
  const profileButton = useRef<HTMLButtonElement>(null);
  const profileCloseButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!profileOpen) return;
    profileCloseButton.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !profileRoot.current?.contains(event.target)) setProfileOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing) {
        setProfileOpen(false);
        profileButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [profileOpen]);
  const [dataSettingsOpen, setDataSettingsOpen] = useState(false);
  const [selectedSpaceId, setSelectedSpaceId] = useState<number | null>(() => {
    const stored = Number(window.localStorage.getItem("repo-board-space"));
    return Number.isSafeInteger(stored) && stored > 0 ? stored : null;
  });
  const [spaceSearch, setSpaceSearch] = useState("");
  const spacePicker = useRef<HTMLDialogElement>(null);
  const spaceSearchInput = useRef<HTMLInputElement>(null);
  const spaceEditor = useRef<HTMLDialogElement>(null);
  const spaceDeleteDialog = useRef<HTMLDialogElement>(null);
  const [branchDelete, setBranchDelete] = useState<{ repo: Repo; branch: Branch } | null>(null);
  const [branchDeleteText, setBranchDeleteText] = useState("");
  const spaceEditNameInput = useRef<HTMLInputElement>(null);
  const [editingSpace, setEditingSpace] = useState<Space | null>(null);
  const [spaceDeleteOpen, setSpaceDeleteOpen] = useState(false);
  const [spaceDeleteText, setSpaceDeleteText] = useState("");
  const [spaceCreateOpen, setSpaceCreateOpen] = useState(false);
  const [spaceNameDraft, setSpaceNameDraft] = useState("");
  const [spaceDescriptionDraft, setSpaceDescriptionDraft] = useState("");
  const [spaceError, setSpaceError] = useState("");
  const [spaceNotesDraft, setSpaceNotesDraft] = useState("");
  const [spaceJiraDraft, setSpaceJiraDraft] = useState<JiraSettings>({ baseUrl: "", patterns: [] });
  const [soundTesting, setSoundTesting] = useState(false);
  const [soundError, setSoundError] = useState("");
  const audioContext = useRef<AudioContext | null>(null);
  const lastEventId = useRef(0);
  const lastSpaceId = useRef<number | null>(null);
  const sensor = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 7 } }));

  const authQuery = useQuery({ queryKey: ["auth"], queryFn: () => api<Auth>("/api/auth"),   refetchInterval: 60_000 });
  const accountsQuery = useQuery({ queryKey: ["accounts"], queryFn: () => api<Account[]>("/api/accounts") });
  const accounts = accountsQuery.data ?? [];
  function accountsChanged() {
    void queryClient.invalidateQueries({ queryKey: ["auth"] });
    void queryClient.invalidateQueries({ queryKey: ["accounts"] });
    void queryClient.invalidateQueries({ queryKey: ["catalog"] });
    void queryClient.invalidateQueries({ queryKey: ["repos"] });
  }
  const spacesQuery = useQuery({ queryKey: ["spaces"], queryFn: () => api<Space[]>("/api/spaces"), enabled: Boolean(authQuery.data?.connected) });
  const spaces = spacesQuery.data ?? [];
  const activeSpace = spaces.find((space) => space.id === selectedSpaceId) ?? spaces[0] ?? null;
  const spaceId = activeSpace?.id;
  const repoQuery = useQuery({ queryKey: ["repos", spaceId], queryFn: () => api<Repo[]>(`/api/spaces/${spaceId}/repos`), enabled: Boolean(authQuery.data?.connected && spaceId), refetchInterval: 60_000 });
  const settingsQuery = useQuery({ queryKey: ["settings", spaceId], queryFn: () => api<Settings>(`/api/spaces/${spaceId}/settings`), enabled: Boolean(authQuery.data?.connected && spaceId) });
  const eventsQuery = useQuery({ queryKey: ["events", spaceId], queryFn: () => api<EventItem[]>(`/api/spaces/${spaceId}/events`), enabled: Boolean(authQuery.data?.connected && spaceId), refetchInterval: 60_000 });
  const catalogQuery = useQuery({ queryKey: ["catalog", repoAccountId], queryFn: () => api<Catalog>(`/api/catalog?accountId=${repoAccountId}`), enabled: Boolean(authQuery.data?.connected && browserOpen), staleTime: 5 * 60_000 });

  const repos = repoQuery.data ?? [];
  const settings: Settings = settingsQuery.data ?? { types: {}, sound: true, notificationTone: notificationTones[0].id, globalStaleDays: 30, doNotDisturbUntil: null, jira: { baseUrl: "", patterns: [] }, cicdBranches: [] };
  const [searchDraft, setSearchDraft] = useState("");
  const [searchCollapses, setSearchCollapses] = useState<TemporaryCollapses>({});
  const [notificationFocus, setNotificationFocus] = useState<NotificationFocus | null>(null);
  const [highlightedElement, setHighlightedElement] = useState<{ repoId: number; type: string; reference: string } | null>(null);
  const boardSearchInput = useRef<HTMLInputElement>(null);
  const [cicdDraft, setCicdDraft] = useState("");
  const search = repoSearchTerms(searchDraft).join(",");
  const searchTerms = useMemo(() => repoSearchTerms(search), [search]);
  const focusedNotification = notificationFocus?.spaceId === spaceId ? notificationFocus : null;
  const focusedRepoId = focusedNotification?.repoId;
  const events = eventsQuery.data ?? [];
  const { columns, setCardNode, refresh } = useMasonry(repos, Math.max(1, fontSize / 100));
  const saveSettings = useMutation({
    mutationFn: (patch: Partial<Settings>) => api(`/api/spaces/${spaceId}/settings`, { method: "PATCH", body: JSON.stringify(patch) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["settings", spaceId] }),
    onError: (error) => setNotice(error.message),
  });

  const createSpace = useMutation({
    mutationFn: (input: { name: string; description: string; jira: JiraSettings }) =>
      api<Space>("/api/spaces", { method: "POST", body: JSON.stringify(input) }),
    onSuccess: (space) => {
      queryClient.setQueryData<Space[]>(["spaces"], (current) => [...(current ?? []).filter((item) => item.id !== space.id), space]);
      queryClient.invalidateQueries({ queryKey: ["settings", space.id] });
      setSelectedSpaceId(space.id);
      setNotificationFocus(null);
      window.localStorage.setItem("repo-board-space", String(space.id));
      setSpaceCreateOpen(false);
      setSpaceNameDraft("");
      setSpaceDescriptionDraft("");
      setSpaceJiraDraft({ baseUrl: "", patterns: [] });
      setSpaceError("");
      setNotice(tf("Espacio «{name}» creado.", { name: space.name }));
    },
    onError: (error) => setSpaceError(error.message),
  });

  const saveSpace = useMutation({
    mutationFn: ({ id, changes }: { id: number; changes: Partial<Pick<Space, "name" | "description" | "notes">> & { jira?: JiraSettings } }) =>
      api<Space>(`/api/spaces/${id}`, { method: "PATCH", body: JSON.stringify(changes) }),
    onSuccess: (updatedSpace) => {
      queryClient.setQueryData<Space[]>(["spaces"], (current) => current?.map((space) => space.id === updatedSpace.id ? updatedSpace : space));
      void queryClient.invalidateQueries({ queryKey: ["spaces"] });
      queryClient.invalidateQueries({ queryKey: ["settings", updatedSpace.id] });
      spaceEditor.current?.close();
      setNotice(t("Datos del espacio guardados."));
    },
    onError: (error) => setSpaceError(error.message),
  });

  const deleteSpace = useMutation({
    mutationFn: (space: Space) => api(`/api/spaces/${space.id}`, { method: "DELETE" }),
    onSuccess: (_result, deletedSpace) => {
      const remainingSpaces = (queryClient.getQueryData<Space[]>(["spaces"]) ?? spaces)
        .filter((space) => space.id !== deletedSpace.id);
      queryClient.setQueryData<Space[]>(["spaces"], remainingSpaces);
      void queryClient.invalidateQueries({ queryKey: ["spaces"] });
      queryClient.removeQueries({ queryKey: ["repos", deletedSpace.id] });
      queryClient.removeQueries({ queryKey: ["settings", deletedSpace.id] });
      queryClient.removeQueries({ queryKey: ["events", deletedSpace.id] });
      const nextSpace = remainingSpaces[0] ?? null;
      setSelectedSpaceId(nextSpace?.id ?? null);
      if (nextSpace) window.localStorage.setItem("repo-board-space", String(nextSpace.id));
      else window.localStorage.removeItem("repo-board-space");
      setNotificationFocus(null);
      setEditingSpace(null);
      setSpaceDeleteOpen(false);
      setSpaceDeleteText("");
      setSpaceError("");
      spaceDeleteDialog.current?.close();
      spaceEditor.current?.close();
      showNotice(tf("Espacio «{name}» eliminado.", { name: deletedSpace.name }), "success");
    },
    onError: (error) => setSpaceError(error.message),
  });

  useEffect(() => {
    if (!spacesQuery.data) return;
    if (selectedSpaceId !== null && spacesQuery.data.some((space) => space.id === selectedSpaceId)) return;
    const firstSpace = spacesQuery.data[0];
    setSelectedSpaceId(firstSpace?.id ?? null);
    if (firstSpace) window.localStorage.setItem("repo-board-space", String(firstSpace.id));
    else window.localStorage.removeItem("repo-board-space");
  }, [spacesQuery.data, selectedSpaceId]);

  useEffect(() => {
    setSearchDraft("");
    setSearchCollapses({});
  }, [spaceId]);

  const focusedRepoAvailable = focusedRepoId !== undefined && repos.some((repo) => repo.id === focusedRepoId);
  useEffect(() => {
    if (!focusedRepoAvailable) return;
    const frame = window.requestAnimationFrame(() => {
      const card = document.getElementById(`repo-card-${focusedRepoId}`);
      card?.focus({ preventScroll: true });
      card?.scrollIntoView({ block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusedRepoId, focusedRepoAvailable]);

  const focusNotification = useCallback((event: EventItem) => {
    if (!queryClient.getQueryData<Space[]>(["spaces"])?.some((space) => space.id === event.spaceId)) {
      setNotice(t("El espacio de esta notificación ya no está disponible."));
      return;
    }
    changePage("repoboard", () => {
      setSelectedSpaceId(event.spaceId);
      window.localStorage.setItem("repo-board-space", String(event.spaceId));
      setNotificationFocus({ spaceId: event.spaceId, repoId: event.repoId, collapses: {} });
      setHighlightedElement({ repoId: event.repoId, type: event.type, reference: event.reference });
      setTimeout(() => setHighlightedElement(null), 8000);
      setEventPanel(false);
      setSettingsOpen(false);
      if (!event.seen) {
        void api(`/api/spaces/${event.spaceId}/events/${event.id}/seen`, { method: "POST" }).then(() => queryClient.invalidateQueries({ queryKey: ["events", event.spaceId] }));
      }
    });
  }, [queryClient, changePage]);

  useEffect(() => {
    if (!focusedNotification || !repoQuery.isSuccess || focusedRepoAvailable) return;
    setNotificationFocus(null);
    setNotice(t("El repositorio de esta notificación ya no está en el espacio."));
  }, [focusedNotification, focusedRepoAvailable, repoQuery.isSuccess]);

  useEffect(() => {
    if (settingsQuery.data?.cicdBranches) setCicdDraft(settingsQuery.data.cicdBranches.join(", "));
  }, [settingsQuery.data?.cicdBranches]);

  const invalidateBoard = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["repos", spaceId] });
    void queryClient.invalidateQueries({ queryKey: ["events", spaceId] });
  }, [queryClient, spaceId]);

  const actionMutation = useMutation({
    mutationFn: ({ path, method, body }: { path: string; method: string; body?: unknown }) =>
      api(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
    onSuccess: (_result, { path }) => {
      invalidateBoard();
      if (!path.endsWith("/refresh")) setNotice(t("Cambios guardados."));
    },
    onError: (error) => setNotice(error.message),
  });

  const deleteBranchMutation = useMutation({
    mutationFn: ({ repo, branch }: { repo: Repo; branch: Branch }) =>
      api(`/api/spaces/${spaceId}/repos/${repo.id}/branches?name=${encodeURIComponent(branch.name)}`, { method: "DELETE" }),
    onSuccess: (_result, { repo, branch }) => {
      invalidateBoard();
      showNotice(tf("Rama «{branch}» borrada de {repo}.", { branch: branch.name, repo: `${repo.owner}/${repo.name}` }), "success");
    },
    onError: (error, { repo, branch }) => {
      invalidateBoard();
      showNotice(tf("No se pudo borrar la rama «{branch}» de {repo}: {error}", { branch: branch.name, repo: `${repo.owner}/${repo.name}`, error: error.message }), "error");
    },
  });

  const refreshing = repoQuery.isFetching || (actionMutation.isPending && Boolean(actionMutation.variables?.path.endsWith("/refresh")));
  const [refreshSpin, setRefreshSpin] = useState(false);
  const refreshingRef = useRef(false);
  refreshingRef.current = refreshing;
  useEffect(() => { if (refreshing) setRefreshSpin(true); }, [refreshing]);
  // El giro termina al acabar una vuelta completa, así que siempre dura al menos una.
  const stopRefreshSpin = useCallback(() => { if (!refreshingRef.current) setRefreshSpin(false); }, []);

  useEffect(() => {
    if (!authQuery.data?.connected || !spaceId) return;
    if (lastSpaceId.current !== spaceId) {
      lastSpaceId.current = spaceId;
      lastEventId.current = 0;
    }
    let active = true;
    let controller: AbortController | null = null;
    const connect = async () => {
      while (active) {
        controller = new AbortController();
        try {
          const response = await fetch(`/api/spaces/${spaceId}/events/stream`, {
            headers: { "X-Repo-Board": "1", ...(lastEventId.current ? { "Last-Event-ID": String(lastEventId.current) } : {}) },
            signal: controller.signal,
          });
          if (!response.ok || !response.body) throw new Error(`SSE HTTP ${response.status}`);
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (active) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const frames = buffer.split("\n\n");
            buffer = frames.pop() ?? "";
            for (const frame of frames) {
              const id = frame.match(/^id:\s*(\d+)/m)?.[1];
              const data = frame.match(/^data:\s*(.+)$/m)?.[1];
              if (!id || !data) continue;
              lastEventId.current = Number(id);
              if (!frame.includes("event: repo-board")) continue;
              const event = JSON.parse(data) as EventItem;
              void queryClient.invalidateQueries({ queryKey: ["repos", spaceId] });
              void queryClient.invalidateQueries({ queryKey: ["events", spaceId] });
              const notificationSettings = settingsQuery.data;
              const dnd = notificationSettings?.doNotDisturbUntil;
              const muted = repos.find((repo) => repo.id === event.repoId)?.muted;
              if (!event.seen && notificationSettings?.types[event.type] !== false && !muted && (!dnd || new Date(dnd) <= new Date())) {
                if ("Notification" in window && Notification.permission === "granted") {
                  const repo = repos.find((item) => item.id === event.repoId);
                  const notification = new Notification(repo ? `${repo.owner}/${repo.name}` : "Repo Board", {
                    body: eventLabel(event),
                    tag: `${event.repoId}-${event.type}-${event.reference}`,
                  });
                  notification.onclick = () => {
                    window.focus();
                    focusNotification(event);
                    notification.close();
                  };
                }
                if (notificationSettings?.sound && audioContext.current?.state === "running") {
                  playNotificationSound(audioContext.current, notificationSettings.notificationTone);
                }
              }
            }
          }
        } catch {
          if (active) await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      }
    };
    void connect();
    return () => { active = false; controller?.abort(); };
  }, [authQuery.data?.connected, focusNotification, queryClient, repos, settingsQuery.data, spaceId]);

  useEffect(() => {
    if (!("Notification" in window) || Notification.permission !== "default") return;
    void Notification.requestPermission();
  }, [authQuery.data?.connected]);

  useEffect(() => {
    const resize = () => refresh();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [refresh]);

  async function testNotificationSound() {
    setSoundError("");
    if (!window.AudioContext) {
      setSoundError(t("Este navegador no admite el sonido de los avisos."));
      return;
    }

    setSoundTesting(true);
    let timeout: number | undefined;
    try {
      if (!audioContext.current || audioContext.current.state === "closed") {
        audioContext.current = new AudioContext();
      }
      const context = audioContext.current;
      if (context.state !== "running") {
        await Promise.race([
          context.resume(),
          new Promise<never>((_, reject) => {
            timeout = window.setTimeout(() => reject(new Error(t("No se pudo iniciar el audio."))), 2000);
          }),
        ]);
      }
      if (context.state !== "running") throw new Error(t("El audio no está disponible."));
      playNotificationSound(context, settings.notificationTone);
    } catch {
      setSoundError(t("No se pudo reproducir el sonido. Vuelve a intentarlo."));
    } finally {
      window.clearTimeout(timeout);
      setSoundTesting(false);
    }
  }

  function openSpacePicker() {
    setSpaceSearch("");
    spacePicker.current?.showModal();
    spaceSearchInput.current?.focus();
  }

  function openSpaceDialog() {
    setSpaceNameDraft("");
    setSpaceDescriptionDraft("");
    setSpaceError("");
    spacePicker.current?.close();
    setSpaceCreateOpen(true);
  }

  function submitSpace(event: React.FormEvent) {
    event.preventDefault();
    const name = spaceNameDraft.trim();
    if (!name) { setSpaceError(t("Indica un nombre para el espacio.")); return; }
    createSpace.mutate({ name, description: spaceDescriptionDraft.trim(), jira: spaceJiraDraft });
  }

  function selectSpace(id: number) {
    const select = () => {
      if (id !== spaceId) setNotificationFocus(null);
      setSelectedSpaceId(id);
      window.localStorage.setItem("repo-board-space", String(id));
      spacePicker.current?.close();
      setSettingsOpen(false);
      setEventPanel(false);
    };
    if (id !== spaceId && notesLeaveGuard.current) notesLeaveGuard.current(select);
    else select();
  }

  function changeBoardSearch(value: string) {
    setNotificationFocus(null);
    setSearchDraft(value);
    if (focusedNotification || repoSearchTerms(value).join(",") !== search) setSearchCollapses({});
  }

  function undoBoardSearch() {
    if (focusedNotification) setNotificationFocus(null);
    else changeBoardSearch("");
    boardSearchInput.current?.focus();
  }

  function updateTemporaryCollapse(repoId: number, change: CollapseChange) {
    function update(current: TemporaryCollapses): TemporaryCollapses {
      const previous = current[repoId];
      const next = "collapsed" in change
        ? { ...previous, collapsed: change.collapsed }
        : { ...previous, collapsedSections: { ...previous?.collapsedSections, ...change.collapsedSections } };
      return { ...current, [repoId]: next };
    }
    if (focusedNotification) {
      // Al plegar la tarjeta enfocada por un aviso se quita su marcado, pero se conserva el resto de la vista.
      const dismiss = repoId === focusedNotification.repoId && "collapsed" in change && change.collapsed;
      setNotificationFocus((current) => current && { ...current, collapses: update(current.collapses), ...(dismiss ? { dismissed: true } : {}) });
    } else {
      setSearchCollapses(update);
    }
  }

  function openSpaceEditor(space: Space) {
    saveSpace.reset();
    deleteSpace.reset();
    setEditingSpace(space);
    setSpaceNameDraft(space.name);
    setSpaceDescriptionDraft(space.description);
    setSpaceNotesDraft(space.notes);
    setSpaceDeleteOpen(false);
    setSpaceDeleteText("");
    spaceDeleteDialog.current?.close();
    const currentSettings = settingsQuery.data;
    setSpaceJiraDraft(currentSettings?.jira ?? { baseUrl: "", patterns: [] });
    setSpaceError("");
    spaceEditor.current?.showModal();
    spaceEditNameInput.current?.focus();
  }

  function closeSpaceEditor() {
    if (saveSpace.isPending || deleteSpace.isPending) return;
    spaceDeleteDialog.current?.close();
    spaceEditor.current?.close();
    setSpaceDeleteOpen(false);
    setSpaceDeleteText("");
    setEditingSpace(null);
  }

  function closeSpaceDeleteDialog() {
    if (deleteSpace.isPending) return;
    spaceDeleteDialog.current?.close();
    setSpaceDeleteOpen(false);
    setSpaceDeleteText("");
    setSpaceError("");
  }

  function submitSpaceEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editingSpace || saveSpace.isPending || spaceDeleteOpen) return;
    const name = spaceNameDraft.trim();
    if (!name) { setSpaceError(t("Indica un nombre para el espacio.")); return; }
    const description = spaceDescriptionDraft.trim();
    const changes: Partial<Pick<Space, "name" | "description" | "notes">> & { jira?: JiraSettings } = {
      ...(name !== editingSpace.name ? { name } : {}),
      ...(description !== editingSpace.description ? { description } : {}),
      ...(spaceNotesDraft !== editingSpace.notes ? { notes: spaceNotesDraft } : {}),
    };
    if (JSON.stringify(spaceJiraDraft) !== JSON.stringify(settingsQuery.data?.jira ?? { baseUrl: "", patterns: [] })) {
      changes.jira = spaceJiraDraft;
    }
    if (Object.keys(changes).length === 0) { closeSpaceEditor(); return; }
    setSpaceError("");
    saveSpace.mutate({ id: editingSpace.id, changes });
  }

  function openAddDialog() {
    setRepoStaleDays(""); setAddError(""); setBrowserOpen(false);
    setRepoAccountId(accounts.find((account) => account.connected)?.id ?? 0);
    setAddOpen(true);
  }

  function closeAddDialog() {
    if (!adding) setAddOpen(false);
  }

  function parseStaleDays(): number | null | undefined {
    const value = repoStaleDays.trim();
    if (!value) return null;
    const days = Number(value);
    if (!Number.isInteger(days) || days < 1 || days > 3650) {
      setAddError(t("El umbral debe ser un número entero de días entre 1 y 3650."));
      return undefined;
    }
    return days;
  }

  async function submitRepositories(fullNames: string[], staleDays: number | null) {
    setAdding(true); setAddError("");
    const failures: string[] = [];
    let addedCount = 0;
    for (const fullName of fullNames) {
      const [owner, name] = fullName.split("/");
      try {
        await api(`/api/spaces/${spaceId}/repos`, { method: "POST", body: JSON.stringify({ owner, name, staleDays, accountId: repoAccountId }) });
        addedCount++;
      } catch (error) {
        failures.push(`${fullName}: ${error instanceof Error ? error.message : t("error desconocido")}`);
      }
    }
    await queryClient.invalidateQueries({ queryKey: ["repos", spaceId] });
    setAdding(false);
    setBrowserOpen(false);
    if (failures.length) {
      setAddError(tf("No se pudo añadir: {error}", { error: failures.join(" · ") }));
      if (addedCount) setNotice(addedCount === 1 ? t("Se ha añadido 1 repositorio.") : tf("Se han añadido {count} repositorios.", { count: addedCount }));
      return;
    }
    setAddOpen(false);
    setNotice(addedCount === 1 ? tf("Se ha añadido {name}.", { name: fullNames[0] }) : tf("Se han añadido {count} repositorios.", { count: addedCount }));
  }

  async function addFromBrowser(fullNames: string[]) {
    const staleDays = parseStaleDays();
    if (staleDays === undefined) { setBrowserOpen(false); return; }
    await submitRepositories(fullNames, staleDays);
  }

  async function reorder(event: DragEndEvent) {
    if (!event.over || event.active.id === event.over.id) return;
    const from = repos.findIndex((repo) => String(repo.id) === event.active.id);
    const to = repos.findIndex((repo) => String(repo.id) === event.over?.id);
    if (from < 0 || to < 0) return;
    const sorted = arrayMove(repos, from, to);
    queryClient.setQueryData(["repos", spaceId], sorted);
    try { await api(`/api/spaces/${spaceId}/repos/reorder`, { method: "POST", body: JSON.stringify({ ids: sorted.map((repo) => repo.id) }) }); }
    catch (error) {
      setNotice(error instanceof Error ? error.message : t("No se pudo guardar el orden."));
      void queryClient.invalidateQueries({ queryKey: ["repos", spaceId] });
    }
  }

  function confirmDeleteBranch(repo: Repo, branch: Branch) {
    setBranchDeleteText("");
    setBranchDelete({ repo, branch });
  }

  function closeBranchDelete() {
    setBranchDelete(null);
    setBranchDeleteText("");
  }

  function submitBranchDelete(event: React.FormEvent) {
    event.preventDefault();
    if (!branchDelete || branchDeleteText !== branchDelete.branch.name) return;
    const { repo, branch } = branchDelete;
    closeBranchDelete();
    deleteBranchMutation.mutate({ repo, branch });
  }

  function saveCicd(event: React.FormEvent) {
    event.preventDefault();
    saveSettings.mutate({ cicdBranches: cicdDraft.split(/[\s,;]+/).filter(Boolean) }, { onSuccess: () => setNotice(t("Ramas protegidas guardadas.")) });
  }

  function snooze(minutes: number | null) {
    const until = minutes === null ? null : new Date(Date.now() + minutes * 60_000).toISOString();
    saveSettings.mutate({ doNotDisturbUntil: until });
  }

  if (authQuery.isLoading) return <div className="loading-screen"><LoaderCircle className="spin" /> {t("Preparando Repo Board…")}</div>;
  if (authQuery.isError) return <div className="loading-screen"><CircleAlert size={18} /> {t("No se pudo conectar con la API:")} {authQuery.error.message}</div>;
  if (!authQuery.data?.connected) {
    return (
      <main className="connect-screen">
        <div className="connect-theme"><ThemeSelector theme={theme} onChange={changeTheme} /><LanguageSelector language={language} onChange={changeLanguage} /></div>
        <div className="connect-card">
          <div className="brand-mark"><GitBranch size={23} /></div>
          <span className="eyebrow">{t("TU ESPACIO DE DESARROLLO")}</span>
          <h1>Repo Board</h1>
          <p>{t("Ramas, revisiones y CI de todos tus repositorios en un único tablero local.")}</p>
          {authQuery.data?.error && <div className="callout error"><CircleAlert size={18} /><span>{localizeApiError(authQuery.data.error)}</span></div>}
          {authQuery.data?.source === "env" && (
            <div className="callout"><CircleAlert size={18} /><span>{t("La conexión se define con")} <code>GITHUB_TOKEN</code> {t("en el archivo")} <code>.env</code>{t(". Corrige el token y reinicia la aplicación.")}</span></div>
          )}
          <button type="button" className="button primary connect-button" onClick={() => setAccountsOpen(true)}>
            <Plus size={17} aria-hidden="true" /> {t("Conectar")}
          </button>
          <div className="connect-foot"><ShieldCheck size={15} /> {t("El token se cifra en la API local y no vuelve al navegador.")}</div>
        </div>
        <footer>{t("Privado por diseño · Solo accesible desde este equipo")}</footer>
        {notice && <Toast message={notice} tone={noticeTone} onClose={() => setNotice("")} />}
        {accountsOpen && <AccountsDialog accounts={accounts} initialProvider="github"
          onClose={() => setAccountsOpen(false)} onChanged={accountsChanged} />}
      </main>
    );
  }
  if (spacesQuery.isLoading) return <div className="loading-screen"><LoaderCircle className="spin" /> {t("Cargando espacios…")}</div>;
  if (spacesQuery.isError) return <div className="loading-screen"><CircleAlert size={18} /> {t("No se pudieron cargar los espacios:")} {spacesQuery.error.message}</div>;

  const selectedProvider = accounts.find((account) => account.id === repoAccountId)?.provider ?? "github";
  const addedRepos = new Set(repos.filter((repo) => repo.provider === selectedProvider).map((repo) => `${repo.owner}/${repo.name}`.toLowerCase()));
  const spaceSearchTerm = normalizeSpaceSearch(spaceSearch.trim());
  const matchingSpaces = spaces.filter(({ name, description }) =>
    normalizeSpaceSearch(name).includes(spaceSearchTerm) || normalizeSpaceSearch(description).includes(spaceSearchTerm),
  );
  const unreadEvents = events.filter((event) => !event.seen).slice(-100).reverse();
  const unreadTotal = events.reduce((total, event) => total + (event.seen ? 0 : 1), 0);
  const quiet = settings.doNotDisturbUntil && new Date(settings.doNotDisturbUntil) > new Date();
  const pullCount = repos.reduce((total, repo) => total + (repo.snapshot?.pullRequests.length ?? 0), 0);
  const staleCount = repos.reduce((total, repo) => total + (repo.snapshot?.branches.filter((branch) => branch.staleReason).length ?? 0), 0);
  const contributorActivity = new Map<string, { pulls: number; branches: number }>();
  for (const repo of repos) {
    const snapshot = repo.snapshot;
    if (!snapshot) continue;
    for (const pull of snapshot.pullRequests) {
      if (!pull.author?.login) continue;
      const entry = contributorActivity.get(pull.author.login) ?? { pulls: 0, branches: 0 };
      entry.pulls += 1;
      contributorActivity.set(pull.author.login, entry);
    }
    for (const branch of snapshot.branches) {
      if (!branch.lastCommitAuthor || branch.protected || branch.cicd || branch.name === snapshot.defaultBranch) continue;
      const entry = contributorActivity.get(branch.lastCommitAuthor) ?? { pulls: 0, branches: 0 };
      entry.branches += 1;
      contributorActivity.set(branch.lastCommitAuthor, entry);
    }
  }
  const contributorItems: SummaryItem[] = [...contributorActivity.entries()]
    .sort(([nameA, a], [nameB, b]) => (b.pulls + b.branches) - (a.pulls + a.branches) || nameA.localeCompare(nameB))
    .map(([login, { pulls, branches }]) => ({
      key: login, title: login, detail: `${pulls} ${pulls === 1 ? "PR" : "PRs"} · ${branches} ${branches === 1 ? t("rama") : t("ramas")}`, query: login,
    }));
  const pullItems: SummaryItem[] = repos.flatMap((repo) => (repo.snapshot?.pullRequests ?? []).map((pull) => ({
    key: `${repo.id}-${pull.number}`, title: pull.title, detail: `${repo.owner}/${repo.name} · #${pull.number} · ${pull.author?.login ?? t("Usuario desconocido")} · ${age(pull.createdAt)}`, query: pull.title,
  })));
  const staleItems: SummaryItem[] = repos.flatMap((repo) => (repo.snapshot?.branches ?? []).filter((branch) => branch.staleReason).map((branch) => ({
    key: `${repo.id}-${branch.name}`, title: branch.name, detail: `${repo.owner}/${repo.name} · ${staleReason(branch.staleReason)}`, query: branch.name,
  })));

  function selectSummaryItem(query: string) {
    changeBoardSearch(query.slice(0, 200));
    boardSearchInput.current?.focus();
  }

  return (
    <div className="app-shell" data-page={page} data-large-ui={fontSize > 100 ? "" : undefined}>
      <header className="topbar">
        <div className="brand-group">
          <a ref={brandRef} className="brand" href="#" data-tooltip={t(page === "repoboard" ? "Volver al inicio del tablero" : page === "databoard" ? "Volver al inicio de Databoard" : "Volver al inicio de Notesboard")}>
            <span className="brand-mark small">{page === "repoboard" ? <GitBranch size={17} /> : page === "databoard" ? <Database size={17} /> : <NotebookPen size={17} />}</span>
            <span>{page === "repoboard" ? "repo" : page === "databoard" ? "data" : "notes"}<span className="brand-accent">board</span></span>
          </a>
          {page !== "repoboard" &&
            <button type="button" className="button primary page-switch" aria-label={t("Ir a Repoboard")} data-tooltip={t("Cambiar a Repoboard")}
              onClick={() => changePage("repoboard")}>
              <GitBranch size={13} aria-hidden="true" />
            </button>}
          {page !== "databoard" &&
            <button type="button" className="button primary page-switch page-switch-data" aria-label={t("Ir a Databoard")} data-tooltip={t("Cambiar a Databoard")}
              onClick={() => changePage("databoard")}>
              <Database size={13} aria-hidden="true" />
            </button>}
          {page !== "notesboard" &&
            <button type="button" className="button primary page-switch page-switch-notes" aria-label={t("Ir a Notesboard")} data-tooltip={t("Cambiar a Notesboard")}
              onClick={() => changePage("notesboard")}>
              <NotebookPen size={13} aria-hidden="true" />
            </button>}
        </div>
        <div className="topbar-right">
          {showBackToTop && <button type="button" className="icon-button" aria-label={t(page === "repoboard" ? "Volver al inicio del tablero" : page === "databoard" ? "Volver al inicio de Databoard" : "Volver al inicio de Notesboard")}
            data-tooltip={t(page === "repoboard" ? "Volver al inicio del tablero" : page === "databoard" ? "Volver al inicio de Databoard" : "Volver al inicio de Notesboard")}
            onClick={() => {
              window.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
              brandRef.current?.focus({ preventScroll: true });
            }}>
            <ArrowUp size={22} aria-hidden="true" />
          </button>}
          {activeSpace && <>
            {page === "repoboard" && <button className="icon-button" aria-label={t("Actualizar ahora")} aria-busy={refreshing} data-tooltip={t("Actualizar los repositorios del espacio\nSe actualiza automáticamente cada minuto")}
              onAnimationIteration={stopRefreshSpin} onAnimationEnd={stopRefreshSpin}
              onClick={() => { setRefreshSpin(true); actionMutation.mutate({ path: `/api/spaces/${activeSpace.id}/refresh`, method: "POST" }); }}>
              <RefreshCw size={22} className={refreshSpin ? "spin" : undefined} />
            </button>}
            <button className={`icon-button ${eventPanel ? "active" : ""}`} aria-label={unreadTotal > 0 ? tf("Notificaciones, {count} nuevas", { count: unreadTotal }) : t("Notificaciones")} data-tooltip={eventPanel ? t("Cerrar las notificaciones") : t("Ver las notificaciones del espacio")} onClick={() => { setProfileOpen(false); setEventPanel(!eventPanel); }}>
              <Bell size={22} />{unreadTotal > 0 && <span className="notification-dot" aria-hidden="true">{unreadTotal > 99 ? "99+" : unreadTotal}</span>}
            </button>
          </>}
          <div className="profile" ref={profileRoot}>
            <button type="button" ref={profileButton} className={`icon-button ${profileOpen ? "active" : ""}`}
              aria-label={t("Preferencias de apariencia")} aria-expanded={profileOpen}
              aria-haspopup="dialog" aria-controls="profile-settings" data-tooltip={t("Preferencias de apariencia")}
              onClick={() => { setEventPanel(false); setProfileOpen(!profileOpen); }}>
              <Cog size={22} aria-hidden="true" />
            </button>
            <button type="button" className="icon-button tiny" aria-label={t("Cuentas")} data-tooltip={t("Cuentas")} onClick={() => setAccountsOpen(true)}><Users size={15} /></button>
            {profileOpen && <aside id="profile-settings" className="profile-settings" role="dialog" aria-labelledby="profile-settings-title">
              <div className="panel-heading">
                <span id="profile-settings-title" className="eyebrow">{t("PERSONALIZACIÓN")}</span>
                <button type="button" ref={profileCloseButton} className="icon-button" aria-label={t("Cerrar preferencias")} onClick={() => { setProfileOpen(false); profileButton.current?.focus(); }}><X size={18} /></button>
              </div>
              <div className="profile-settings-row"><ThemeSelector theme={theme} onChange={changeTheme} /></div>
              <LanguageSelector language={language} onChange={changeLanguage} />
              <div className="profile-settings-row">
                <span>{t("Tamaño de letra")}</span>
                <div className="font-size-control" role="group" aria-label={t("Tamaño de fuente")}>
                  {fontSizes.map(({ value, label }) => (
                    <button key={value} type="button" className="font-size-option" data-size={value}
                      aria-label={`${t(label)} (${value} %)`}
                      data-tooltip={tf("Tamaño de fuente: {label} ({size} %)", { label: t(label).toLowerCase(), size: value })}
                      aria-pressed={fontSize === value}
                      onClick={() => {
                        setFontSize(value);
                        window.localStorage.setItem("repo-board-font-size", String(value));
                      }}>
                      <span aria-hidden="true">A</span>
                    </button>
                  ))}
                </div>
              </div>
              <footer className="profile-settings-version">Repo Board v{appVersion}</footer>
            </aside>}
          </div>
        </div>
      </header>

      <main className={`main-content${page === "databoard" ? " databoard-main" : ""}${!activeSpace ? " main-content-empty" : ""}`}>
        {activeSpace ? <>
          <section className="space-header">
            <div className="space-identity">
              <div className="space-title-row">
                <h1>{activeSpace.name}</h1>
                <button type="button" className="button soft space-action-button" aria-label={t("Editar espacio")} data-tooltip={t("Editar el nombre, la descripción y las notas del espacio")}
                  aria-haspopup="dialog" aria-controls="space-editor" onClick={() => openSpaceEditor(activeSpace)}>
                  <Pencil size={14} aria-hidden="true" />
                </button>
                <button type="button" className="button primary space-action-button" aria-label={t("Cambiar espacio")} data-tooltip={t("Cambiar espacio: busca, selecciona o crea un espacio")}
                  aria-haspopup="dialog" aria-controls="space-picker" onClick={openSpacePicker}>
                  <ArrowLeftRight size={14} aria-hidden="true" />
                </button>
                {page === "databoard" && <button type="button" className="button soft space-action-button" aria-label={t("Ajustes de Databoard")} data-tooltip={t("Configurar Databoard")}
                  aria-haspopup="dialog" onClick={() => setDataSettingsOpen(true)}>
                  <Settings2 size={14} aria-hidden="true" />
                </button>}
              </div>
              {activeSpace.description && <p className="subheading">{activeSpace.description}</p>}
            </div>
            {page === "repoboard" && <div className="summary">
              <div className="summary-tile"><GitBranch size={17} /><strong>{repos.length}</strong><span>{t("repositorios")}</span></div>
              <SummaryPicker icon={<GitPullRequest size={17} />} count={pullCount} label={t("pull requests")} items={pullItems} onSelect={selectSummaryItem} />
              <SummaryPicker icon={<Clock3 size={17} />} count={staleCount} label={t("ramas obsoletas")} warning={staleCount > 0} items={staleItems} onSelect={selectSummaryItem} />
              <SummaryPicker icon={<Users size={17} />} count={contributorItems.length} label={t("contribuidores")} items={contributorItems} onSelect={selectSummaryItem} />
            </div>}
          </section>

          {page === "repoboard" ? <>
          <section className="toolbar">
          <div className="search-field"><Search size={16} aria-hidden="true" /><input ref={boardSearchInput} aria-label={t("Buscar PR, rama o autor")} placeholder={t("Buscar PR, rama o autor…")} maxLength={200} value={focusedNotification ? "" : searchDraft} onChange={(event) => changeBoardSearch(event.target.value)} /></div>
          <div className="toolbar-actions">
            {(search || focusedNotification) && <button type="button" className="button primary space-action-button" aria-label={t("Deshacer búsqueda")}
              data-tooltip={focusedNotification ? t("Salir del enfoque de la notificación y restaurar la vista anterior") : t("Borrar la búsqueda y restaurar el estado de plegado anterior")}
              onClick={undoBoardSearch}><Undo2 size={16} aria-hidden="true" /></button>}
            <button className={`button soft ${quiet ? "quiet-active" : ""}`} data-tooltip={t("Configurar el espacio activo")} onClick={() => setSettingsOpen(true)}><Settings2 size={16} /> {t("Ajustes")}</button>
            <button className="button primary" data-tooltip={t("Añadir un repositorio al espacio activo")} onClick={openAddDialog}><Plus size={16} /> {t("Añadir repo")}</button>
          </div>
          </section>

          {quiet && <div className="dnd-banner"><BellOff size={16} /> {t("No molestar está activado hasta")} {new Date(settings.doNotDisturbUntil!).toLocaleString(language)} <button onClick={() => snooze(null)}>{t("Reanudar avisos")}</button></div>}

          {repoQuery.isLoading ? <div className="empty-board"><LoaderCircle className="spin" /> {t("Cargando repositorios…")}</div> : repos.length === 0 ? (
            <div className="empty-board"><div className="empty-icon"><GitBranch size={24} /></div><h2>{t("Este espacio está listo")}</h2><p>{t("Ramas, revisiones y CI de todos tus repositorios en un único tablero local.")}</p><button className="button primary" onClick={openAddDialog}><Plus size={16} /> {t("Añadir primer repositorio")}</button></div>
          ) : (
            <DndContext sensors={sensor} collisionDetection={closestCenter} onDragEnd={(event) => void reorder(event)}>
            <SortableContext items={repos.map((repo) => String(repo.id))} strategy={verticalListSortingStrategy}>
              <div className="masonry">
                {columns.map((column) => <div className="masonry-column" key={column.id}>{column.repos.map((repo) => (
                  <SortableRepo
                    key={repo.id}
                    repo={repo}
                    showAccountBadge={accounts.length > 1}
                    account={accounts.find((account) => account.id === repo.accountId)}
                    spaceId={activeSpace.id}
                    onError={setNotice}
                    search={focusedNotification ? "" : search}
                    searchTerms={focusedNotification ? [] : searchTerms}
                    focusedRepoId={focusedNotification?.dismissed ? undefined : focusedRepoId}
                    focusActive={focusedRepoId !== undefined}
                    highlightedElement={highlightedElement}
                    temporaryCollapse={(focusedNotification ? focusedNotification.collapses : searchCollapses)[repo.id]}
                    onTemporaryCollapse={(change) => updateTemporaryCollapse(repo.id, change)}
                    jira={settingsQuery.data?.jira}
                    onNode={setCardNode}
                    onMute={(muted) => actionMutation.mutate({ path: `/api/spaces/${activeSpace.id}/repos/${repo.id}`, method: "PATCH", body: { muted } })}
                    onRemove={() => {
                      if (window.confirm(tf("¿Quitar {repo} del espacio?", { repo: `${repo.owner}/${repo.name}` }))) actionMutation.mutate({ path: `/api/spaces/${activeSpace.id}/repos/${repo.id}`, method: "DELETE" });
                    }}
                    onDeleteBranch={(branch) => confirmDeleteBranch(repo, branch)}
                  />
                ))}</div>)}
              </div>
            </SortableContext>
          </DndContext>
        )}
        {repoQuery.isError && <div className="callout error"><CircleAlert size={17} />{repoQuery.error.message}</div>}
          </> : page === "databoard" ? <DataBoardPage key={activeSpace.id} spaceId={activeSpace.id} notify={showNotice} /> :
            <NotesBoardPage key={activeSpace.id} spaceId={activeSpace.id} dark={theme === "dark"} notify={showNotice} leaveGuard={notesLeaveGuard} />}
        </> : <section className="empty-spaces">
        <div className="empty-icon"><GitBranch size={24} /></div>
        <span className="eyebrow">{t("ESPACIOS")}</span>
        <h1>{t("Crea tu primer espacio")}</h1>
        <p>{t("Organiza repositorios, ajustes y notas en espacios independientes.")}</p>
        <button className="button primary" onClick={openSpaceDialog}><Plus size={16} /> {t("Crear espacio")}</button>
        </section>}
      </main>

      {activeSpace && <dialog id="space-picker" className="space-picker" ref={spacePicker} aria-labelledby="space-picker-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            spacePicker.current?.close();
          }
        }}
        onClick={(event) => { if (event.target === event.currentTarget) spacePicker.current?.close(); }}>
        <div className="space-picker-content">
          <div className="panel-heading">
            <h2 id="space-picker-title">{t("Cambiar espacio")}</h2>
            <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={() => spacePicker.current?.close()}><X size={18} /></button>
          </div>
          <label className="catalog-search space-picker-search">
            <Search size={16} aria-hidden="true" />
            <input ref={spaceSearchInput} type="search" aria-label={t("Buscar espacios")} placeholder={t("Buscar por nombre o descripción…")} value={spaceSearch} onChange={(event) => setSpaceSearch(event.target.value)} />
          </label>
          <div className="space-picker-results">
            {matchingSpaces.length ? <ul className="space-picker-list">
              {matchingSpaces.map((space) => <li key={space.id}>
                <button type="button" className="space-picker-option" data-tooltip={tf("Abrir el espacio «{name}»", { name: space.name })} aria-current={space.id === activeSpace.id ? "true" : undefined} onClick={() => selectSpace(space.id)}>
                  <span><strong>{space.name}</strong>{space.description && <small>{space.description}</small>}</span>
                  {space.id === activeSpace.id && <span className="space-picker-current"><Check size={14} aria-hidden="true" /> {t("Activo")}</span>}
                </button>
              </li>)}
            </ul> : <p className="quiet-empty" role="status">{t("No hay espacios que coincidan con tu búsqueda.")}</p>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button primary" onClick={openSpaceDialog}><Plus size={15} /> {t("Crear espacio")}</button>
          </div>
        </div>
      </dialog>}

      {branchDelete && <dialog id="branch-delete" className="space-picker branch-delete" aria-labelledby="branch-delete-title"
        ref={(element) => { if (element && !element.open) element.showModal(); }}
        onCancel={(event) => { event.preventDefault(); closeBranchDelete(); }}
        onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); closeBranchDelete(); } }}
        onClick={(event) => { if (event.target === event.currentTarget) closeBranchDelete(); }}>
        <form className="space-picker-content" onSubmit={submitBranchDelete}>
          <div className="panel-heading">
            <h2 id="branch-delete-title">{t("Borrar rama obsoleta")}</h2>
            <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={closeBranchDelete}><X size={18} /></button>
          </div>
          <div className="settings-content">
            <p className="branch-delete-text">
              {t("Vas a borrar la rama")} <strong>{branchDelete.branch.name}</strong> {t("de")} <strong>{branchDelete.repo.owner}/{branchDelete.repo.name}</strong> {tf("en {provider}. Esta acción no se puede deshacer.", { provider: branchDelete.repo.provider === "github" ? "GitHub" : "Bitbucket" })}
            </p>
            <div className="form-field">
              <label htmlFor="branch-delete-name">{t("Escribe el nombre de la rama para confirmar")}</label>
              <input id="branch-delete-name" className="space-name-input" autoFocus autoComplete="off" spellCheck={false} placeholder={branchDelete.branch.name}
                value={branchDeleteText} onChange={(event) => setBranchDeleteText(event.target.value)} />
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="button soft" onClick={closeBranchDelete}>{t("Cancelar")}</button>
            <button type="submit" className="button danger" disabled={branchDeleteText !== branchDelete.branch.name}><Trash2 size={14} aria-hidden="true" /> {t("Borrar rama")}</button>
          </div>
        </form>
      </dialog>}

      {activeSpace && editingSpace && <dialog id="space-editor" className="space-picker space-editor" ref={spaceEditor} aria-labelledby="edit-space-title"
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            closeSpaceEditor();
          }
        }}
        onCancel={(event) => { if (saveSpace.isPending || deleteSpace.isPending) event.preventDefault(); }}
        onClick={(event) => { if (event.target === event.currentTarget) closeSpaceEditor(); }}>
        <form className="space-picker-content" onSubmit={submitSpaceEdit}>
          <div className="panel-heading">
            <h2 id="edit-space-title">{t("Editar espacio")}</h2>
            <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={closeSpaceEditor} disabled={saveSpace.isPending || deleteSpace.isPending}><X size={18} /></button>
          </div>
          <div className="settings-content">
            <div className="form-field">
              <label htmlFor="edit-space-name">{t("Nombre")}</label>
              <input id="edit-space-name" className="space-name-input" ref={spaceEditNameInput} autoComplete="off" maxLength={100} required readOnly={saveSpace.isPending || deleteSpace.isPending} value={spaceNameDraft} onChange={(event) => { setSpaceNameDraft(event.target.value); setSpaceError(""); }} />
            </div>
            <div className="form-field">
              <label htmlFor="edit-space-description">{t("Descripción")} <em>{t("(opcional)")}</em></label>
              <textarea id="edit-space-description" className="space-notes-input" maxLength={500} readOnly={saveSpace.isPending || deleteSpace.isPending} value={spaceDescriptionDraft} onChange={(event) => setSpaceDescriptionDraft(event.target.value)} />
            </div>
            <div className="form-field">
              <label htmlFor="edit-space-notes">{t("Notas internas")}</label>
              <textarea id="edit-space-notes" className="space-notes-input" maxLength={20_000} readOnly={saveSpace.isPending || deleteSpace.isPending} value={spaceNotesDraft} onChange={(event) => setSpaceNotesDraft(event.target.value)} />
            </div>
            <div className="setting-block">
              <strong>{t("Enlaces a Jira")}</strong>
              <small>{t("La configuración se aplica a todos los repositorios del espacio.")}</small>
              <label className="form-field jira-field">{t("URL de Jira")}
                <input name="jira-base-url" type="url" autoComplete="off" spellCheck={false} placeholder="https://tuempresa.atlassian.net" defaultValue={spaceJiraDraft.baseUrl} disabled={saveSpace.isPending || deleteSpace.isPending} onChange={(event) => setSpaceJiraDraft({ ...spaceJiraDraft, baseUrl: event.target.value })} />
              </label>
              <label className="form-field jira-field">{t("Patrones (claves de proyecto)")}
                <input name="jira-patterns" autoComplete="off" spellCheck={false} placeholder="PROJ, OPS" defaultValue={spaceJiraDraft.patterns.join(", ")} disabled={saveSpace.isPending || deleteSpace.isPending} onChange={(event) => setSpaceJiraDraft({ ...spaceJiraDraft, patterns: event.target.value.split(/[\s,;]+/).filter(Boolean) })} />
                <small>{t("Separa los patrones con comas. Los enlaces solo se muestran si indicas una URL y al menos un patrón.")}</small>
              </label>
            </div>
            {spaceError && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{spaceError}</span></div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button danger space-delete-trigger" aria-haspopup="dialog" aria-controls="space-delete"
              onClick={() => { setSpaceDeleteOpen(true); setSpaceDeleteText(""); setSpaceError(""); }} disabled={saveSpace.isPending}>
              <Trash2 size={14} aria-hidden="true" /> {t("Eliminar espacio")}
            </button>
            <button type="button" className="button soft" onClick={closeSpaceEditor} disabled={saveSpace.isPending}>{t("Cancelar")}</button>
            <button type="submit" className="button primary" disabled={saveSpace.isPending || !spaceNameDraft.trim()}>{saveSpace.isPending ? t("Guardando…") : t("Guardar cambios")}</button>
          </div>
        </form>
      </dialog>}

      {spaceDeleteOpen && editingSpace && <dialog id="space-delete" className="space-picker branch-delete" aria-labelledby="space-delete-title"
        ref={(element) => { spaceDeleteDialog.current = element; if (element && !element.open) element.showModal(); }}
        onCancel={(event) => { event.preventDefault(); closeSpaceDeleteDialog(); }}
        onKeyDown={(event) => { if (event.key === "Escape" && !event.nativeEvent.isComposing) { event.preventDefault(); closeSpaceDeleteDialog(); } }}
        onClick={(event) => { if (event.target === event.currentTarget) closeSpaceDeleteDialog(); }}>
        <form className="space-picker-content" onSubmit={(event) => {
          event.preventDefault();
          if (!deleteSpace.isPending && spaceDeleteText.trim() === editingSpace.name) deleteSpace.mutate(editingSpace);
        }}>
          <div className="panel-heading">
            <h2 id="space-delete-title">{t("Eliminar espacio")}</h2>
            <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={closeSpaceDeleteDialog} disabled={deleteSpace.isPending}><X size={18} /></button>
          </div>
          <div className="settings-content">
            <p className="branch-delete-text">
              {t("Se eliminará el espacio")} <strong>{editingSpace.name}</strong>{t(", incluidos sus repositorios, fuentes de datos, ajustes y actividad. Esta acción no se puede deshacer.")}
            </p>
            <p className="branch-delete-text">{t("También se eliminarán las notas de NotesBoard.")}</p>
            <div className="form-field">
              <label htmlFor="delete-space-name">{t("Escribe el nombre del espacio para confirmar")}</label>
              <input id="delete-space-name" className="space-name-input" autoFocus autoComplete="off" spellCheck={false} placeholder={editingSpace.name}
                readOnly={deleteSpace.isPending} value={spaceDeleteText} onChange={(event) => { setSpaceDeleteText(event.target.value); setSpaceError(""); }} />
            </div>
            {spaceError && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{spaceError}</span></div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button soft" onClick={closeSpaceDeleteDialog} disabled={deleteSpace.isPending}>{t("Cancelar")}</button>
            <button type="submit" className="button danger" disabled={deleteSpace.isPending || spaceDeleteText.trim() !== editingSpace.name}>
              <Trash2 size={14} aria-hidden="true" /> {deleteSpace.isPending ? "Eliminando…" : t("Eliminar definitivamente")}
            </button>
          </div>
        </form>
      </dialog>}

      {spaceCreateOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !createSpace.isPending) setSpaceCreateOpen(false); }} onKeyDown={(event) => { if (event.key === "Escape" && !createSpace.isPending) setSpaceCreateOpen(false); }}>
        <form className="settings-modal add-modal" onSubmit={submitSpace} role="dialog" aria-modal="true" aria-labelledby="create-space-title">
          <div className="panel-heading"><div><span className="eyebrow">{t("NUEVO ESPACIO")}</span><h2 id="create-space-title">{t("Crear espacio")}</h2></div><button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={() => setSpaceCreateOpen(false)} disabled={createSpace.isPending}><X size={18} /></button></div>
          <div className="settings-content">
            <div className="form-field">
              <label htmlFor="space-name">{t("Nombre")}</label>
              <input id="space-name" className="space-name-input" autoFocus autoComplete="off" maxLength={100} value={spaceNameDraft} onChange={(event) => { setSpaceNameDraft(event.target.value); setSpaceError(""); }} />
            </div>
            <div className="form-field">
              <label htmlFor="space-description">{t("Descripción")} <em>{t("(opcional)")}</em></label>
              <textarea id="space-description" className="space-notes-input" maxLength={500} value={spaceDescriptionDraft} onChange={(event) => setSpaceDescriptionDraft(event.target.value)} />
            </div>
            <div className="setting-block">
              <strong>{t("Enlaces a Jira")}</strong>
              <small>{t("La configuración se aplica a todos los repositorios del espacio.")}</small>
              <label className="form-field jira-field">{t("URL de Jira")}
                <input name="jira-base-url" type="url" autoComplete="off" spellCheck={false} placeholder="https://tuempresa.atlassian.net" defaultValue={spaceJiraDraft.baseUrl} disabled={createSpace.isPending} onChange={(event) => setSpaceJiraDraft({ ...spaceJiraDraft, baseUrl: event.target.value })} />
              </label>
              <label className="form-field jira-field">{t("Patrones (claves de proyecto)")}
                <input name="jira-patterns" autoComplete="off" spellCheck={false} placeholder="PROJ, OPS" defaultValue={spaceJiraDraft.patterns.join(", ")} disabled={createSpace.isPending} onChange={(event) => setSpaceJiraDraft({ ...spaceJiraDraft, patterns: event.target.value.split(/[\s,;]+/).filter(Boolean) })} />
                <small>{t("Separa los patrones con comas. Los enlaces solo se muestran si indicas una URL y al menos un patrón.")}</small>
              </label>
            </div>
            {spaceError && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{spaceError}</span></div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button soft" onClick={() => setSpaceCreateOpen(false)} disabled={createSpace.isPending}>{t("Cancelar")}</button>
            <button type="submit" className="button primary" disabled={createSpace.isPending || !spaceNameDraft.trim()}>{createSpace.isPending ? <><LoaderCircle className="spin" size={15} /> {t("Creando…")}</> : <><Plus size={15} /> {t("Crear espacio")}</>}</button>
          </div>
        </form>
      </div>}

      {eventPanel && spaceId && <aside className="event-panel">
        <div className="panel-heading"><div><span className="eyebrow">{t("ACTIVIDAD")}</span><h2>{t("Notificaciones")}</h2></div><button className="icon-button" aria-label={t("Cerrar notificaciones")} onClick={() => setEventPanel(false)}><X size={18} /></button></div>
        <div className="event-actions">
          {unreadEvents.length > 0 && <button className="text-button" onClick={() => markSeen(unreadEvents, spaceId).then(() => queryClient.invalidateQueries({ queryKey: ["events", spaceId] }))}><CheckCheck size={14} /> {t("Marcar todo como leído")}</button>}
          {events.some((e) => e.seen) && <button className="text-button" onClick={() => api(`/api/spaces/${spaceId}/events/seen`, { method: "DELETE" }).then(() => queryClient.invalidateQueries({ queryKey: ["events", spaceId] }))}><Trash2 size={14} /> {t("Limpiar leídos")}</button>}
        </div>
        <div className="event-list">{events.slice(-100).reverse().map((event) => {
          const repo = repos.find((item) => item.id === event.repoId);
          const label = eventLabel(event);
          const eventDate = new Date(event.createdAt);
          const timeStr = eventDate.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" });
          const content = <><strong>{repo ? `${repo.owner}/${repo.name}` : t("Repositorio no disponible")}</strong><span className="event-summary">{label}</span><time dateTime={event.createdAt}>{event.payload.author ? `${event.payload.author} · ` : ""}{age(event.createdAt)} · {timeStr}</time></>;
          return <div className={`event-row ${event.seen ? "seen" : ""}`} key={event.id}>
            <span className="event-icon"><Activity size={15} aria-hidden="true" /></span>
            {repo
              ? <button type="button" className="event-content event-link" data-tooltip={tf("Mostrar {repo} en el tablero", { repo: `${repo.owner}/${repo.name}` })} onClick={() => focusNotification(event)}>{content}</button>
              : <div className="event-content">{content}</div>}
            {!event.seen && <button aria-label={t("Marcar como leído")} className="read-event" onClick={() => api(`/api/spaces/${spaceId}/events/${event.id}/seen`, { method: "POST" }).then(() => queryClient.invalidateQueries({ queryKey: ["events", spaceId] }))}><Check size={14} /></button>}
          </div>;
        })}{events.length === 0 && <p className="quiet-empty">{t("Aún no hay actividad nueva.")}</p>}</div>
      </aside>}

      {dataSettingsOpen && page === "databoard" && activeSpace && <DataSettingsDialog spaceId={activeSpace.id} notify={showNotice} onClose={() => setDataSettingsOpen(false)} />}

      {settingsOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false); }}>
        <section className="settings-modal">
          <div className="panel-heading"><div><span className="eyebrow">{t("PERSONALIZA TU TABLERO")}</span><h2>{t("Ajustes")}</h2></div><button className="icon-button" aria-label={t("Cerrar ajustes")} onClick={() => setSettingsOpen(false)}><X size={18} /></button></div>
          <div className="settings-content">
            {activeSpace && <div className="setting-block">
              <strong>{t("Datos y notas del espacio")}</strong>
              <div className="button-row"><button type="button" className="button soft" aria-haspopup="dialog" aria-controls="space-editor" onClick={() => openSpaceEditor(activeSpace)}><Pencil size={15} aria-hidden="true" /> {t("Editar espacio")}</button></div>
            </div>}
            <label className="setting-row"><span><strong>{t("Umbral global de ramas obsoletas")}</strong><small>{t("Los repositorios pueden definir un umbral propio.")}</small></span><span className="number-setting"><input type="number" min="1" max="3650" value={settings.globalStaleDays} onChange={(event) => saveSettings.mutate({ globalStaleDays: Number(event.target.value) || 30 })} /> {t("días")}</span></label>
            <div className="setting-block"><strong>{t("Notificaciones del navegador")}</strong><small>{t("Elige qué cambios quieres recibir.")}</small>
              {[...eventLabels].map(([type, label]) => <label className="check-row" key={type}><input type="checkbox" checked={settings.types[type] !== false} onChange={(event) => saveSettings.mutate({ types: { ...settings.types, [type]: event.target.checked } })} /><span>{t(label)}</span></label>)}
            </div>
            <div className="setting-block">
              <strong>{t("Sonido de las notificaciones")}</strong>
              <label className="check-row"><input type="checkbox" checked={settings.sound} onChange={(event) => saveSettings.mutate({ sound: event.target.checked })} /><span>{t("Reproducir un sonido al recibir avisos")}</span></label>
              <div className="button-row sound-controls">
                <select aria-label={t("Tono de notificación")} data-tooltip={t("Elegir el sonido de las notificaciones de este espacio")}
                  value={settings.notificationTone ?? notificationTones[0].id} disabled={!settingsQuery.isSuccess || saveSettings.isPending || soundTesting}
                  onChange={(event) => {
                    const tone = notificationTones.find((option) => option.id === event.target.value);
                    if (tone) saveSettings.mutate({ notificationTone: tone.id });
                  }}>
                  {notificationTones.map(({ id, label }) => <option key={id} value={id}>{t(label)}</option>)}
                </select>
                <button type="button" className="button soft" disabled={soundTesting || saveSettings.isPending}
                  aria-busy={soundTesting} onClick={() => void testNotificationSound()}>
                  <Activity size={15} aria-hidden="true" /> {t("Probar sonido")}
                </button>
              </div>
              {soundError && <small role="alert">{soundError}</small>}
            </div>
            <form className="setting-block" onSubmit={saveCicd}>
              <strong>{t("Ramas protegidas")}</strong>
              <small>{t("Se muestran al final de cada repositorio, nunca cuentan como obsoletas y no se pueden borrar. La rama principal de cada repositorio y las protegidas en GitHub siempre se incluyen.")}</small>
              <div className="form-field jira-field">
                <label htmlFor="cicd-branches">{t("Ramas o patrones")}</label>
                <input id="cicd-branches" autoComplete="off" spellCheck={false} placeholder="main, dev, staging, devops/*" value={cicdDraft} onChange={(event) => setCicdDraft(event.target.value)} />
                <small>{t("Separa varias con comas.")} <code>*</code> {t("sustituye cualquier texto:")} <code>devops/*</code> {t("incluye")} <code>devops/infra</code>.</small>
              </div>
              <div className="button-row"><button className="button primary" type="submit" disabled={saveSettings.isPending}>{t("Guardar ramas")}</button></div>
            </form>
            <div className="setting-block"><strong>{t("No molestar")}</strong><small>{t("Silencia temporalmente los avisos del navegador.")}</small><div className="button-row">
              <button className="button soft" data-tooltip={t("Silenciar avisos durante 30 minutos")} onClick={() => snooze(30)}>30 min</button><button className="button soft" data-tooltip={t("Silenciar avisos durante una hora")} onClick={() => snooze(60)}>{t("1 hora")}</button>
              <button className="button soft" data-tooltip={t("Silenciar avisos hasta las próximas 9:00")} onClick={() => { const tomorrow = new Date(); tomorrow.setHours(9, 0, 0, 0); if (tomorrow <= new Date()) tomorrow.setDate(tomorrow.getDate() + 1); saveSettings.mutate({ doNotDisturbUntil: tomorrow.toISOString() }); }}>{t("Hasta mañana")}</button>
              <button className="button soft" data-tooltip={t("Desactivar No molestar y reanudar avisos")} onClick={() => snooze(null)}>{t("Desactivado")}</button>
            </div></div>
            <div className="setting-block"><div className="repo-picker-heading"><span><strong>{t("Repositorios")}</strong><small>{t("Configura el umbral, silencia o quita repositorios del tablero.")}</small></span><button className="button soft" onClick={() => { setSettingsOpen(false); openAddDialog(); }}><Plus size={15} /> {t("Añadir repositorio")}</button></div>
              <div className="managed-repos">{repos.map((repo) => <div className="managed-repo" key={repo.id}>
                <span>{repo.owner}/{repo.name}</span>
                <select aria-label={t("Cuenta")} value={repo.accountId} onChange={(event) => actionMutation.mutate({ path: `/api/spaces/${activeSpace?.id}/repos/${repo.id}`, method: "PATCH", body: { accountId: Number(event.target.value) } })}>
                  {accounts.filter((account) => account.provider === repo.provider && (account.connected || account.id === repo.accountId)).map((account) => <option key={account.id} value={account.id}>{account.label}</option>)}
                </select>
                <input aria-label={tf("Días de obsolescencia de {name}", { name: repo.name })} type="number" min="1" max="3650" placeholder={`${settings.globalStaleDays} d`} value={repo.staleDays ?? ""} onChange={(event) => actionMutation.mutate({ path: `/api/spaces/${activeSpace?.id}/repos/${repo.id}`, method: "PATCH", body: { staleDays: event.target.value ? Number(event.target.value) : null } })} />
                <button className={`icon-button tiny ${repo.muted ? "muted-active" : ""}`} aria-label={repo.muted ? t("Activar avisos del repositorio") : t("Silenciar avisos del repositorio")} onClick={() => actionMutation.mutate({ path: `/api/spaces/${activeSpace?.id}/repos/${repo.id}`, method: "PATCH", body: { muted: !repo.muted } })}>{repo.muted ? <BellOff size={14} /> : <Bell size={14} />}</button>
                <button className="icon-button tiny danger-button" aria-label={t("Quitar repositorio del espacio")} onClick={() => { if (window.confirm(tf("¿Quitar {repo}?", { repo: `${repo.owner}/${repo.name}` }))) actionMutation.mutate({ path: `/api/spaces/${activeSpace?.id}/repos/${repo.id}`, method: "DELETE" }); }}><Trash2 size={14} /></button>
              </div>)}</div>
            </div>
          </div>
        </section>
      </div>}

      {addOpen && <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeAddDialog(); }} onKeyDown={(event) => { if (event.key === "Escape") closeAddDialog(); }}>
        <form className="settings-modal add-modal" onSubmit={(event) => { event.preventDefault(); setAddError(""); setBrowserOpen(true); }} role="dialog" aria-modal="true" aria-labelledby="add-repo-title">
          <div className="panel-heading"><div><span className="eyebrow">{t("NUEVO REPOSITORIO")}</span><h2 id="add-repo-title">{t("Añadir repositorio")}</h2></div><button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={closeAddDialog}><X size={18} /></button></div>
          <div className="settings-content">
            <fieldset className="provider-field" disabled={adding}>
              <legend>{t("Cuenta")}</legend>
              <div className="provider-options">
                {accounts.filter((account) => account.connected).map((account) => (
                  <RepoAccountOption key={account.id} account={account} showBadge={accounts.length > 1}
                    checked={repoAccountId === account.id} onSelect={() => { setRepoAccountId(account.id); setAddError(""); }} />
                ))}
              </div>
            </fieldset>
            <div className="form-field">
              <label htmlFor="add-repo-stale">{t("Días para considerar una rama obsoleta")} <em>{t("(opcional)")}</em></label>
              <input id="add-repo-stale" type="number" min="1" max="3650" placeholder={tf("Global: {count} días", { count: settings.globalStaleDays })} value={repoStaleDays} onChange={(event) => setRepoStaleDays(event.target.value)} />
              <small>{t("Si lo dejas vacío, se usa el umbral global.")}</small>
            </div>
            {addError && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{addError}</span></div>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button soft" onClick={closeAddDialog} disabled={adding}>{t("Cancelar")}</button>
            <button type="submit" autoFocus className="button primary" disabled={adding || !accounts.some((account) => account.connected && account.id === repoAccountId)}><GitBranch size={15} /> {t("Elegir repositorios")}</button>
          </div>
        </form>
      </div>}

      {browserOpen && <RepoBrowser
        provider={selectedProvider}
        repositories={catalogQuery.data?.repositories}
        account={catalogQuery.data?.user.login}
        tokensUrl={catalogQuery.data?.tokensUrl}
        loading={catalogQuery.isLoading || catalogQuery.isRefetching}
        error={catalogQuery.isError ? catalogQuery.error.message : null}
        added={addedRepos}
        busy={adding}
        onRefresh={() => void catalogQuery.refetch()}
        onClose={() => setBrowserOpen(false)}
        onConfirm={(names) => void addFromBrowser(names)}
      />}

      {accountsOpen && <AccountsDialog accounts={accounts} onClose={() => setAccountsOpen(false)} onChanged={accountsChanged} />}
      {notice && <Toast message={notice} tone={noticeTone} onClose={() => setNotice("")} />}
    </div>
  );
}

function SortableRepo(props: {
  repo: Repo; search: string; searchTerms: string[]; focusedRepoId?: number; focusActive?: boolean; highlightedElement: { repoId: number; type: string; reference: string } | null; temporaryCollapse?: SearchCollapse; onTemporaryCollapse: (change: CollapseChange) => void;
  showAccountBadge: boolean;
  account?: Account;
  jira?: JiraSettings; onNode: (id: number, element: HTMLElement | null) => void;
  spaceId: number; onError: (message: string) => void;
  onMute: (muted: boolean) => void; onRemove: () => void; onDeleteBranch: (branch: Branch) => void;
}) {
  const { repo, search, searchTerms, focusedRepoId, highlightedElement, temporaryCollapse, jira, spaceId } = props;
  const detailsId = `repo-details-${repo.id}`;
  const queryClient = useQueryClient();
  const collapseKey = ["repo-collapse", spaceId, repo.id];
  const savingCollapse = useIsMutating({ mutationKey: collapseKey, exact: true }) > 0;
  const saveCollapse = useMutation({
    mutationKey: collapseKey,
    mutationFn: (change: CollapseChange) => api(`/api/spaces/${spaceId}/repos/${repo.id}`, {
      method: "PATCH", body: JSON.stringify(change),
    }),
    onSuccess: async (_result, change) => {
      const queryKey = ["repos", spaceId];
      await queryClient.cancelQueries({ queryKey, exact: true });
      queryClient.setQueryData<Repo[]>(queryKey, (current) => current?.map((item) => {
        if (item.id !== repo.id) return item;
        if ("collapsed" in change) return { ...item, collapsed: change.collapsed };
        return { ...item, collapsedSections: { ...item.collapsedSections, ...change.collapsedSections } };
      }));
      void queryClient.invalidateQueries({ queryKey, exact: true });
    },
    onError: (error) => props.onError(tf("No se pudo guardar el estado del repositorio: {error}", { error: error.message })),
  });
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: String(repo.id) });
  const mergedRef = useCallback((node: HTMLElement | null) => {
    setNodeRef(node);
    props.onNode(repo.id, node);
  }, [setNodeRef, repo.id, props.onNode]);
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1 };
  const snapshot = repo.syncErrorStatus === 401 ? null : repo.snapshot;
  const repoMatches = Boolean(search) && matchesRepoSearch(`${repo.owner}/${repo.name}`, searchTerms);
  const pulls = (snapshot?.pullRequests ?? []).filter((pull) => !search || repoMatches || matchesSearch(pull, searchTerms));
  const hasPendingReview = pulls.some((pull) => pull.reviewDecision !== null && !["APPROVED", "CHANGES_REQUESTED"].includes(pull.reviewDecision));
  const pullCount = snapshot && pulls.length !== snapshot.pullRequests.length ? `${pulls.length}/${snapshot.pullRequests.length}` : pulls.length;
  const branchMatches = (branch: Branch) => !search || repoMatches || matchesRepoSearch(branch.name, searchTerms) || matchesRepoSearch(branch.lastCommitAuthor ?? "", searchTerms);
  const workingBranches = snapshot?.branches.filter((branch) => !branch.staleReason && !branch.cicd && !branch.protected && branch.name !== snapshot.defaultBranch && branchMatches(branch)) ?? [];
  const staleBranches = snapshot?.branches.filter((branch) => branch.staleReason && branchMatches(branch)) ?? [];
  const protectedBranches = snapshot?.branches.filter((branch) => (branch.cicd || branch.protected) && branchMatches(branch)) ?? [];
  const showProtected = snapshot?.branches.some((branch) => branch.cicd || branch.protected);
  const hasMatches = repoMatches || pulls.length > 0 || workingBranches.length > 0 || staleBranches.length > 0 || protectedBranches.length > 0;
  const temporary = Boolean(search) || Boolean(props.focusActive);
  const highlighted = props.focusActive ? focusedRepoId === repo.id : Boolean(search) && hasMatches;
  const collapsed = temporary ? temporaryCollapse?.collapsed ?? !highlighted : repo.collapsed;
  const collapseBusy = !temporary && savingCollapse;

  function changeCollapse(change: CollapseChange) {
    if (temporary) props.onTemporaryCollapse(change);
    else if (!savingCollapse) saveCollapse.mutate(change);
  }

  function sectionProps(section: RepoSectionId, count: number) {
    const sectionCollapsed = temporary
      ? temporaryCollapse?.collapsedSections?.[section] ?? (!highlighted || count === 0)
      : repo.collapsedSections?.[section] ?? (section === "protected" || count === 0);
    return {
      id: `${detailsId}-${section}`,
      collapsed: sectionCollapsed,
      saving: collapseBusy,
      onToggle: () => changeCollapse({ collapsedSections: { [section]: !sectionCollapsed } }),
    };
  }

  return (
    <article id={`repo-card-${repo.id}`} tabIndex={-1} aria-label={`${repo.owner}/${repo.name}`}
      className={`repo-card${repo.muted ? " repo-muted" : ""}${highlighted ? " repo-search-match" : ""}${hasPendingReview ? " repo-has-pending-review" : ""}`} ref={mergedRef} style={style as React.CSSProperties}>
      <div className="repo-header">
        <button className="drag-handle" aria-label={t("Arrastrar para reordenar")} {...attributes} {...listeners}><GripVertical size={17} /></button>
        <span className="repo-symbol"><GitBranch size={17} /></span>
        <div className="repo-heading">
          <a href={snapshot?.url ?? `https://${repo.provider === "github" ? "github.com" : "bitbucket.org"}/${repo.owner}/${repo.name}`} target="_blank" rel="noreferrer">{repo.owner}<span>/</span>{repo.name} <ExternalLink className="github-link-icon" size={12} aria-hidden="true" /></a>
          <div className="repo-summary-badges">
            {props.showAccountBadge && <AccountBadge id={repo.accountId} account={props.account} />}
            {repo.unreadEvents > 0 && <span className="repo-unread" data-tooltip={tf("Avisos sin leer: {count}", { count: repo.unreadEvents })}>{repo.unreadEvents} {repo.unreadEvents === 1 ? t("nuevo") : t("nuevos")}</span>}
            {snapshot && <>
              <RepoSummaryBadge label={t("Pull requests abiertos")} count={pullCount} icon={<GitPullRequest size={12} />} />
              <RepoSummaryBadge label={t("Ramas en curso")} count={workingBranches.length} icon={<GitBranch size={12} />} />
              <RepoSummaryBadge label={t("Ramas obsoletas")} count={staleBranches.length} icon={<Clock3 size={12} />} warning={staleBranches.length > 0} />
              <RepoSummaryBadge label={t("Ramas protegidas")} count={protectedBranches.length} icon={<ShieldCheck size={12} />} />
            </>}
          </div>
        </div>
        <button type="button" className="icon-button tiny repo-toggle" aria-label={`${collapsed ? t("Desplegar") : t("Plegar")} ${repo.owner}/${repo.name}`}
          aria-expanded={!collapsed} aria-controls={detailsId} aria-disabled={collapseBusy}
          onClick={() => changeCollapse({ collapsed: !collapsed })}>
          {collapsed ? <ChevronDown size={16} aria-hidden="true" /> : <ChevronUp size={16} aria-hidden="true" />}
        </button>
        <button className={`icon-button tiny ${repo.muted ? "muted-active" : ""}`} aria-label={repo.muted ? t("Activar avisos del repositorio") : t("Silenciar avisos del repositorio")} onClick={() => props.onMute(!repo.muted)}>{repo.muted ? <BellOff size={15} /> : <Bell size={15} />}</button>
        <button className="icon-button tiny danger-button" aria-label={t("Quitar repositorio del espacio")} onClick={props.onRemove}><X size={16} /></button>
      </div>

      <div id={detailsId} className="repo-details" hidden={collapsed}>
      {repo.syncError && <div className="callout error" role="alert">{tf("Error al actualizar: {error}", { error: repo.syncError })}</div>}
      {snapshot ? <>
        <RepoSection {...sectionProps("pulls", pulls.length)} title={t("Pull requests")} icon={<GitPullRequest size={14} />} count={pullCount}>
          {pulls.length === 0 ? <p className="section-empty">{snapshot.pullRequests.length ? t("Ningún PR coincide con los filtros.") : t("No hay PRs abiertos.")}</p> :
            <div className="repo-item-list">{pulls.map((pull) => {
              const isHighlighted = highlightedElement?.repoId === repo.id && highlightedElement?.type?.startsWith("pr_") && String(highlightedElement?.reference) === String(pull.number);
              return <div className={`repo-item-card${isHighlighted ? " highlighted-item" : ""}`} key={pull.number}>
              <div className="repo-item-title-row">
                <a className="repo-item-title" href={pull.url} target="_blank" rel="noreferrer"><span>{pull.title}</span><ExternalLink className="github-link-icon" size={12} aria-hidden="true" /></a>
                <JiraLinks tickets={findJiraTickets(jira, pull.headRefName, pull.title)} />
                {pull.isDraft && <span className="draft-badge">{t("Draft")}</span>}
              </div>
              <div className="repo-item-meta"><span className="pr-number">#{pull.number}</span><span>{pull.author?.login ?? t("Usuario desconocido")}</span><span>{age(pull.createdAt)}</span></div>
              <div className="repo-item-status">
                <span className={`status-pill ${reviewClass(pull.reviewDecision)}`} title={reviewText(pull.reviewDecision)}>{pull.reviewDecision === "APPROVED" ? <CheckCircle2Icon /> : pull.reviewDecision === "CHANGES_REQUESTED" ? <CircleAlert size={13} /> : <Clock3 size={13} />}{reviewText(pull.reviewDecision)}</span>
                <MergePill pull={pull} />
                <span className={`status-pill ${ciClass(pull.ci)}`}><CIIcon ci={pull.ci} />{ciText(pull.ci)}</span>
              </div>
            </div>;
            })}</div>}
        </RepoSection>

        <RepoSection {...sectionProps("working", workingBranches.length)} title={t("En curso")} icon={<GitBranch size={14} />} count={workingBranches.length}>
          {workingBranches.length === 0 ? <p className="section-empty">{t("No hay ramas en curso.")}</p> : <div className="repo-item-list">{workingBranches.map((branch) => {
            const isHighlighted = highlightedElement?.repoId === repo.id && highlightedElement?.type === "branch_working" && highlightedElement?.reference === branch.name;
            return <WorkingBranchCard key={branch.name} branch={branch} repoUrl={snapshot.url} jira={jira} highlighted={isHighlighted} />;
          })}</div>}
        </RepoSection>

        <RepoSection {...sectionProps("stale", staleBranches.length)} title={t("Obsoletas")} icon={<Clock3 size={14} />} count={staleBranches.length} warning={staleBranches.length > 0}>
          {staleBranches.length === 0 ? <p className="section-empty">{t("Todo al día.")}</p> : <div className="branch-list">{staleBranches.map((branch) => {
            const isHighlighted = highlightedElement?.repoId === repo.id && highlightedElement?.type === "branch_stale" && highlightedElement?.reference === branch.name;
            return <BranchRow key={branch.name} branch={branch} jira={jira} repoUrl={snapshot.url} stale deleteBlocked={snapshot.protectionAvailable === false} onDelete={snapshot.protectionAvailable === false ? undefined : () => props.onDeleteBranch(branch)} highlighted={isHighlighted} />;
          })}</div>}
        </RepoSection>
        {showProtected && <RepoSection {...sectionProps("protected", protectedBranches.length)} title={t("Protegidas")} icon={<ShieldCheck size={14} />}
          count={protectedBranches.length} className="protected-section">
          {protectedBranches.length === 0 ? <p className="section-empty">{t("Ninguna rama protegida coincide con la búsqueda.")}</p> :
            <div className="branch-list">{protectedBranches.map((branch) => <BranchRow key={branch.name} branch={branch} jira={jira} repoUrl={snapshot.url} locked />)}</div>}
        </RepoSection>}
        <div className="repo-footer">{repo.fetchedAt ? tf("Actualizado {age}", { age: age(repo.fetchedAt) }) : t("Pendiente de actualización")}{repo.staleDays ? tf(" · Umbral {count} d", { count: repo.staleDays }) : ""}</div>
      </> : !repo.syncError && <div className="repo-loading"><LoaderCircle className="spin" size={16} /> {t("Cargando repositorios…")}</div>}</div>
    </article>
  );
}

type SummaryItem = { key: string; title: string; detail: string; query: string };

function SummaryPicker({ icon, count, label, warning = false, items, onSelect }: {
  icon: React.ReactNode; count: number; label: string; warning?: boolean; items: SummaryItem[]; onSelect: (query: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const empty = items.length === 0;

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => { if (empty) setOpen(false); }, [empty]);

  return <div className="summary-picker" ref={root}>
    <button type="button" className={`summary-tile summary-trigger${warning ? " summary-warn" : ""}`} disabled={empty}
      aria-haspopup="true" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
      {icon}<strong>{count}</strong><span>{label}</span>
    </button>
    {open && <div className="summary-popover" role="group" aria-label={tf("Filtrar por {label}", { label })}>
      {items.map((item) => <button type="button" key={item.key} className="summary-option" title={item.title}
        onClick={() => { setOpen(false); onSelect(item.query); }}>
        <span className="summary-option-title">{item.title}</span>
        <span className="summary-option-detail">{item.detail}</span>
      </button>)}
    </div>}
  </div>;
}

function RepoSummaryBadge({ label, count, icon, warning = false }: { label: string; count: string | number; icon: React.ReactNode; warning?: boolean }) {
  const text = `${label}: ${count}`;
  return <span className={`count-pill repo-summary-badge${warning ? " stale-count" : ""}`} role="img" aria-label={text} data-tooltip={text}>
    {icon}{count}
  </span>;
}


function RepoSection({ id, title, icon, count, warning, className = "", collapsed, saving, onToggle, children }: {
  id: string; title: string; icon: React.ReactNode; count: string | number; warning?: boolean; className?: string;
  collapsed: boolean; saving: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return <section className={`repo-section ${className}`}>
    <div className="section-title">
      <span>{icon} {title}</span>
      <div className="section-actions">
        <span className={`count-pill${warning ? " stale-count" : ""}`}>{count}</span>
        <button type="button" className="icon-button section-toggle" aria-label={`${collapsed ? t("Desplegar") : t("Plegar")} ${title}`}
          aria-expanded={!collapsed} aria-controls={id} aria-disabled={saving} onClick={onToggle}>
          {collapsed ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronUp size={14} aria-hidden="true" />}
        </button>
      </div>
    </div>
    <div id={id} className="section-content" hidden={collapsed}>{children}</div>
  </section>;
}

function WorkingBranchCard({ branch, repoUrl, jira, highlighted = false }: { branch: Branch; repoUrl: string; jira?: JiraSettings; highlighted?: boolean }) {
  const bitbucket = repoUrl.startsWith("https://bitbucket.org/");
  const ref = bitbucket ? encodeURIComponent(branch.name) : branch.name.split("/").map(encodeURIComponent).join("/");
  const latestPull = branch.associatedPullRequests?.reduce<NonNullable<Branch["associatedPullRequests"]>[number] | undefined>(
    (latest, pull) => !latest || pull.number > latest.number ? pull : latest, undefined,
  );
  const hasOpenPull = latestPull?.state === "OPEN" && latestPull.isDraft === false;
  return <div className={`repo-item-card working-branch${highlighted ? " highlighted-item" : ""}`}>
    <div className="repo-item-title-row">
      <a className="repo-item-title working-branch-link" href={`${repoUrl}/${bitbucket ? "branch" : "tree"}/${ref}`} target="_blank" rel="noreferrer"><span>{branch.name}</span><ExternalLink className="github-link-icon" size={12} aria-hidden="true" /></a>
      <JiraLinks tickets={findJiraTickets(jira, branch.name)} />
    </div>
    <div className="repo-item-meta branch-meta">
      <span>{branch.lastCommitAuthor ?? t("Autor desconocido")}</span>
      <span>{branch.lastCommitAt
        ? <time dateTime={branch.lastCommitAt} title={new Date(branch.lastCommitAt).toLocaleString(getLanguage())}>{age(branch.lastCommitAt)}</time>
        : t("Fecha desconocida")}</span>
    </div>
    {hasOpenPull && <div className="repo-item-status">
      <span className="status-pill success"><GitPullRequest size={13} aria-hidden="true" /> {t("PR abierto")}</span>
    </div>}
  </div>;
}

function BranchRow({ branch, jira, repoUrl, stale = false, locked = false, deleteBlocked = false, onDelete, highlighted = false }: { branch: Branch; jira?: JiraSettings; repoUrl?: string; stale?: boolean; locked?: boolean; deleteBlocked?: boolean; onDelete?: () => void; highlighted?: boolean }) {
  const bitbucket = repoUrl?.startsWith("https://bitbucket.org/") ?? false;
  const ref = bitbucket ? encodeURIComponent(branch.name) : branch.name.split("/").map(encodeURIComponent).join("/");
  return <div className={`branch-row ${stale ? `stale ${branch.staleKind ?? ""}` : ""} ${locked ? "locked" : ""} ${highlighted ? "highlighted-item" : ""}`}>
    <GitBranch size={14} />
    {repoUrl
      ? <a className="branch-name branch-link" href={`${repoUrl}/${bitbucket ? "branch" : "tree"}/${ref}`} target="_blank" rel="noreferrer" title={branch.name}><span>{branch.name}</span><ExternalLink className="github-link-icon" size={12} aria-hidden="true" /></a>
      : <span className="branch-name" title={branch.name}>{branch.name}</span>}
    <JiraLinks tickets={findJiraTickets(jira, branch.name)} />
    {locked && <span className="cicd-tag" title={t("Rama protegida: no se marca como obsoleta ni se puede borrar")}>{branch.cicd ? "CI/CD" : t("Protegida")}</span>}
    {branch.protected && <span className="protected-tag" title={t("Rama protegida")}><ShieldCheck size={12} /></span>}
    {stale && <><span className="stale-reason" title={staleReason(branch.staleReason)}>{staleReason(branch.staleReason)}</span>{deleteBlocked
      ? <button type="button" className="branch-delete-warning" aria-label={t("No se pudieron consultar las protecciones. No se pueden borrar ramas.")}
        data-tooltip={t("No se pudieron consultar las protecciones. No se pueden borrar ramas.")}><AlertTriangle size={14} aria-hidden="true" /></button>
      : onDelete && <button className="delete-branch" aria-label={t("Borrar rama")} onClick={onDelete}><Trash2 size={14} /></button>}</>}
  </div>;
}

function MergePill({ pull }: { pull: Pull }) {
  const { text, tone } = mergeInfo(pull);
  return <span className={`status-pill ${tone}`}>{tone === "success" ? <GitMerge size={13} /> : tone === "muted" ? <Clock3 size={13} /> : <CircleAlert size={13} />}{text}</span>;
}

function CIIcon({ ci }: { ci: string }) {
  if (ci === "UNKNOWN") return <Clock3 size={13} />;
  if (["SUCCESS", "NEUTRAL", "SKIPPED"].includes(ci)) return <CircleCheck size={13} />;
  if (["FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"].includes(ci)) return <CircleAlert size={13} />;
  return <LoaderCircle size={13} />;
}

function CheckCircle2Icon() { return <Check size={13} />; }

function Toast({ message, tone = "info", onClose }: { message: string; tone?: "info" | "success" | "error"; onClose: () => void }) {
  useEffect(() => { const timer = setTimeout(onClose, tone === "error" ? 8000 : 5000); return () => clearTimeout(timer); }, [message, tone, onClose]);
  return <div className={`toast toast-${tone}`} role={tone === "error" ? "alert" : "status"}>
    {tone === "success" && <CircleCheck size={22} aria-hidden="true" />}
    {tone === "error" && <CircleAlert size={22} aria-hidden="true" />}
    <span>{message}</span><button aria-label={t("Cerrar el aviso")} onClick={onClose}><X size={18} /></button>
  </div>;
}

export default App;
