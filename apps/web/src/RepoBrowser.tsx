import { t, tf } from "./i18n";
import { useEffect, useMemo, useState } from "react";
import { Archive, Check, CircleAlert, ExternalLink, GitBranch, GitFork, LoaderCircle, Lock, Plus, RefreshCw, Search, Star, X } from "lucide-react";

export type CatalogRepository = {
  full_name: string; owner: string; avatar_url: string; private: boolean; html_url: string;
  description: string | null; language: string | null; stars: number | null; fork: boolean | null; archived: boolean | null; pushed_at: string | null;
};

type Props = {
  provider: "github" | "bitbucket";
  repositories: CatalogRepository[] | undefined;
  account: string | undefined;
  tokensUrl: string | undefined;
  loading: boolean;
  error: string | null;
  added: Set<string>;
  busy: boolean;
  onRefresh: () => void;
  onClose: () => void;
  onConfirm: (fullNames: string[]) => void;
};

const PAGE_SIZE = 60;

function pushedAgo(value: string | null): string {
  if (!value) return t("Sin actividad");
  const days = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000));
  if (days === 0) return t("Activo hoy");
  if (days < 30) return tf("Hace {count} d", { count: days });
  if (days < 365) return tf("Hace {count} m", { count: Math.floor(days / 30) });
  return tf("Hace {count} a", { count: Math.floor(days / 365) });
}

export function RepoBrowser({ provider, repositories, account, tokensUrl, loading, error, added, busy, onRefresh, onClose, onConfirm }: Props) {
  const [search, setSearch] = useState("");
  const [owner, setOwner] = useState("all");
  const [visibility, setVisibility] = useState<"all" | "private" | "public">("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [limit, setLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  useEffect(() => { setLimit(PAGE_SIZE); }, [search, owner, visibility]);

  const owners = useMemo(() => [...new Set((repositories ?? []).map((repo) => repo.owner))].sort((a, b) => a.localeCompare(b)), [repositories]);
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return (repositories ?? []).filter((repo) =>
      (owner === "all" || repo.owner === owner)
      && (visibility === "all" || (visibility === "private") === repo.private)
      && (!query || `${repo.full_name} ${repo.description ?? ""} ${repo.language ?? ""}`.toLowerCase().includes(query)));
  }, [repositories, search, owner, visibility]);
  const visible = filtered.slice(0, limit);

  function toggle(fullName: string) {
    setSelected((old) => old.includes(fullName) ? old.filter((name) => name !== fullName) : [...old, fullName]);
  }

  return (
    <div className="modal-backdrop top" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <section className="browser-modal" role="dialog" aria-modal="true" aria-labelledby="browser-title">
        <div className="panel-heading">
          <div><span className="eyebrow">{provider === "github" ? "GITHUB" : "BITBUCKET"}</span><h2 id="browser-title">{t("Elegir repositorios")}</h2></div>
          <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={onClose} disabled={busy}><X size={18} /></button>
        </div>

        <div className="browser-toolbar">
          <div className="catalog-search"><Search size={15} /><input autoFocus aria-label={t("Buscar repositorio")} placeholder={t("Buscar por nombre, descripción o lenguaje…")} value={search} onChange={(event) => setSearch(event.target.value)} /></div>
          <select aria-label={t("Propietario")} data-tooltip={t("Filtrar repositorios por propietario")} value={owner} onChange={(event) => setOwner(event.target.value)}>
            <option value="all">{t("Todos los propietarios")}</option>
            {owners.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
          <select aria-label={t("Visibilidad")} data-tooltip={t("Filtrar repositorios públicos o privados")} value={visibility} onChange={(event) => setVisibility(event.target.value as typeof visibility)}>
            <option value="all">{t("Públicos y privados")}</option>
            <option value="public">{t("Solo públicos")}</option>
            <option value="private">{t("Solo privados")}</option>
          </select>
        </div>

        <div className="browser-body">
          {loading && <div className="browser-state"><LoaderCircle className="spin" size={20} /> {t("Cargando repositorios…")}</div>}
          {error && <div className="callout error" role="alert"><CircleAlert size={16} /><span>{error}</span></div>}
          {repositories && repositories.length === 0 && <div className="browser-empty">
            <CircleAlert size={22} />
            <strong>{t("El token no da acceso a ningún repositorio")}{account ? <> {t("de")} <em>{account}</em></> : ""}</strong>
            {provider === "github" && <><p>{t("La conexión funciona, pero GitHub no devuelve repositorios para este token. Causas habituales:")}</p>
            <ul>
              <li><em>{t("Organización con SSO:")}</em> {t("autoriza el token para ella con")} <em>Configure SSO</em>.</li>
              <li><em>{t("Token de grano fino:")}</em> {t("debe tener como propietario del recurso la organización y acceso a los repositorios; la organización puede exigir aprobación.")}</li>
              <li><em>{t("Token clásico:")}</em> {t("necesita los permisos")} <code>repo</code> {t("y")} <code>read:org</code>.</li>
            </ul></>}
            <div className="browser-empty-actions">
              <button type="button" className="button soft" onClick={onRefresh}><RefreshCw size={14} /> {t("Actualizar lista")}</button>
              {tokensUrl && <a className="button soft" href={tokensUrl} target="_blank" rel="noreferrer">{t("Gestionar tokens")} <ExternalLink className="github-link-icon" size={12} aria-hidden="true" /></a>}
            </div>
          </div>}
          {repositories && repositories.length > 0 && filtered.length === 0 && <div className="browser-state">{t("Ningún repositorio coincide con los filtros.")}</div>}
          {visible.length > 0 && <div className="repo-grid" role="group" aria-label={t("Repositorios accesibles")}>
            {visible.map((repo) => {
              const isAdded = added.has(repo.full_name.toLowerCase());
              const isSelected = selected.includes(repo.full_name);
              return (
                <button type="button" key={repo.full_name} className={`repo-tile ${isSelected ? "selected" : ""} ${isAdded ? "added" : ""}`}
                  data-tooltip={isAdded ? t("Este repositorio ya está en el espacio") : isSelected ? t("Quitar este repositorio de la selección") : t("Seleccionar este repositorio para añadirlo")}
                  aria-pressed={isSelected} disabled={isAdded || busy} onClick={() => toggle(repo.full_name)}>
                  <span className="tile-check">{isSelected && <Check size={13} />}</span>
                  <span className="tile-head">
                    {repo.avatar_url && <img src={repo.avatar_url} alt="" loading="lazy" />}
                    <span className="tile-name"><small>{repo.owner}</small><strong>{repo.full_name.slice(repo.owner.length + 1)}</strong></span>
                  </span>
                  <span className="tile-description">{repo.description ?? t("Sin descripción")}</span>
                  <span className="tile-meta">
                    {repo.private && <span className="tile-badge"><Lock size={11} /> {t("Privado")}</span>}
                    {repo.fork && <span className="tile-badge"><GitFork size={11} /> Fork</span>}
                    {repo.archived && <span className="tile-badge warn"><Archive size={11} /> {t("Archivado")}</span>}
                    {repo.language && <span>{repo.language}</span>}
                    {repo.stars !== null && repo.stars > 0 && <span><Star size={11} /> {repo.stars}</span>}
                    {(provider === "github" || repo.pushed_at) && <span>{pushedAgo(repo.pushed_at)}</span>}
                  </span>
                  {isAdded && <span className="tile-added"><GitBranch size={12} /> {t("Ya está en el tablero")}</span>}
                </button>
              );
            })}
          </div>}
          {filtered.length > visible.length && <div className="browser-more">
            <button type="button" className="button soft" onClick={() => setLimit((old) => old + PAGE_SIZE)}>{t("Mostrar más (")}{filtered.length - visible.length} {t("restantes)")}</button>
          </div>}
        </div>

        <div className="modal-actions browser-actions">
          <span className="browser-count">{repositories ? tf("{count} de {total} repositorios", { count: filtered.length, total: repositories.length }) : ""}</span>
          {selected.length > 0 && <button type="button" className="text-button" onClick={() => setSelected([])} disabled={busy}>{t("Limpiar selección")}</button>}
          <button type="button" className="button soft" onClick={onClose} disabled={busy}>{t("Cancelar")}</button>
          <button type="button" className="button primary" disabled={selected.length === 0 || busy} onClick={() => onConfirm(selected)}>
            {busy ? <><LoaderCircle className="spin" size={15} /> {t("Añadiendo…")}</> : <><Plus size={15} /> {selected.length === 1 ? t("Añadir 1 repositorio") : tf("Añadir {count} repositorios", { count: selected.length })}</>}
          </button>
        </div>
      </section>
    </div>
  );
}
