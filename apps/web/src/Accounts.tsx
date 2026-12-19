import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, Pencil, Plus, Trash2, X } from "lucide-react";
import { api } from "./api";
import { getLanguage, t, tf } from "./i18n";
import { DocDialog } from "./DocDialog";
import { PROVIDERS, type Provider } from "./providers";

export type Account = {
  id: number; provider: Provider; label: string; login: string; avatarUrl: string;
  source: "env" | "stored"; connected: boolean;
};

type AccountDetails = { login: string | null; expiresAt: string | null };
const accountColors = ["#315fa3", "#9d4b28", "#7144a0", "#08745e", "#a13d58", "#805b17", "#376b80", "#845078"];
const accountHelp = import.meta.glob<string>("../../../help/*/*.md", {
  query: "?raw", import: "default", eager: true,
});

function accountSuffix(account: Account, details?: AccountDetails) {
  const provider = account.provider === "github" ? "GitHub" : "Bitbucket Cloud";
  const login = account.connected ? details?.login ?? account.login : account.login;
  const parts = account.label === "GitHub" && account.provider === "github" ? [] : [provider];
  if (login) parts.push(login);
  if (!account.connected) parts.push(t("Sin datos"));
  return parts.map((part) => ` · ${part}`).join("");
}

export function AccountBadge({ id, account }: { id: number; account?: Account }) {
  const details = useAccountDetails(id, !!account?.connected && !account.login);
  const description = account ? account.label + accountSuffix(account, details.data) : `${t("Cuenta")} ${id + 1}`;
  return <Badge id={id} description={description} />;
}

function Badge({ id, description }: { id: number; description: string }) {
  return <span className="account-badge" role="img" aria-label={description} title={description}
    style={{ backgroundColor: accountColors[id % accountColors.length] }}>{id + 1}</span>;
}

export function RepoAccountOption({ account, showBadge, checked, onSelect }: {
  account: Account; showBadge: boolean; checked: boolean; onSelect: () => void;
}) {
  const details = useAccountDetails(account.id, !account.login);
  const name = account.label + accountSuffix(account, details.data);
  return <label className="provider-option repo-account-option">
    <input type="radio" name="repo-account" value={account.id} checked={checked} onChange={onSelect} aria-label={name} />
    {showBadge && <Badge id={account.id} description={name} />}
    <span>{name}</span>
  </label>;
}

function useAccountDetails(id: number, enabled: boolean) {
  return useQuery({
    queryKey: ["account-details", id],
    queryFn: () => api<AccountDetails>(`/api/accounts/${id}/details`),
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}

function AccountCard({ account, showBadge, busy, onEdit, onRemove }: { account: Account; showBadge: boolean; busy: boolean; onEdit: () => void; onRemove: () => void }) {
  const details = useAccountDetails(account.id, account.connected);
  const loading = account.connected && (details.isPending || details.isFetching);
  const data = account.connected && !loading && !details.isError ? details.data : undefined;
  const expiry = loading ? t("Cargando…") : data?.expiresAt
    ? new Date(data.expiresAt).toLocaleDateString(getLanguage(), { year: "numeric", month: "short", day: "numeric" })
    : t("Sin datos");
  const suffix = accountSuffix(account, details.data);
  return <div className="account-card">
    <div className="account-card-heading">
      {showBadge && <Badge id={account.id} description={account.label + suffix} />}
      <div className="account-card-name" title={account.label + suffix}>
        <strong>{account.label}</strong><span>{suffix}</span>
      </div>
      <div className="account-card-expiry" title={t("Caducidad del token")} aria-label={`${t("Caducidad del token")}: ${expiry}`}>
        <CalendarClock size={15} aria-hidden="true" /><span>{expiry}</span>
      </div>
      {account.source !== "env" && <button type="button" className="icon-button tiny" aria-label={t("Actualizar token")} disabled={busy} onClick={onEdit}><Pencil size={14} /></button>}
      {account.source !== "env" && account.connected && <button type="button" className="icon-button tiny danger-button" aria-label={t("Eliminar cuenta")} disabled={busy} onClick={onRemove}><Trash2 size={14} /></button>}
    </div>
    {account.connected && details.isError && <div className="callout error" role="alert">{details.error.message}</div>}
  </div>;
}

export function AccountHelp({ provider, onClose }: { provider: Provider; onClose: () => void }) {
  return <DocDialog title={PROVIDERS.find((option) => option.id === provider)?.name ?? provider}
    markdown={accountHelp[`../../../help/${provider}/${getLanguage()}.md`] ?? tf("No se encontró la ayuda para {provider} ({language}).", { provider, language: getLanguage() })}
    onClose={onClose} />;
}

export function AccountsDialog({ accounts, onClose, onChanged, initialProvider }: { accounts: Account[]; onClose: () => void; onChanged: () => void; initialProvider?: Provider }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Account | "new" | null>(initialProvider ? "new" : null);
  const [provider, setProvider] = useState<Account["provider"]>(initialProvider ?? "github");
  const [label, setLabel] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [helpOpen, setHelpOpen] = useState(false);
  const save = useMutation({
    mutationFn: () => {
      if (editing !== "new" && editing?.id === 0) {
        return api("/api/auth/token", { method: "POST", body: JSON.stringify({ token }) });
      }
      return api(editing === "new" ? "/api/accounts" : `/api/accounts/${editing?.id}`, {
        method: editing === "new" ? "POST" : "PUT",
        body: JSON.stringify({ provider, label, token, email: provider === "bitbucket" && email.trim() ? email.trim() : undefined }),
      });
    },
    onSuccess: () => { setEditing(null); setToken(""); setError(""); void queryClient.invalidateQueries({ queryKey: ["account-details"] }); onChanged(); },
    onError: (failure) => setError(failure.message),
  });
  const remove = useMutation({
    mutationFn: (account: Account) => account.id === 0
      ? api("/api/auth/logout", { method: "POST" })
      : api(`/api/accounts/${account.id}`, { method: "DELETE" }),
    onSuccess: () => { setError(""); void queryClient.invalidateQueries({ queryKey: ["account-details"] }); onChanged(); },
    onError: (failure) => setError(failure.message),
  });
  const busy = save.isPending || remove.isPending;
  function edit(account: Account | "new") {
    setEditing(account);
    setProvider(account === "new" ? "github" : account.provider);
    setLabel(account === "new" ? "" : account.label);
    setEmail("");
    setToken("");
    setError("");
  }
  return <div className="modal-backdrop top" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    onKeyDown={(event) => { if (event.key === "Escape" && !busy) onClose(); }}>
    <section className="settings-modal add-modal accounts-modal" role="dialog" aria-modal="true" aria-labelledby="accounts-title">
      <div className="panel-heading">
        <h2 id="accounts-title">{t("Cuentas")}</h2>
        <button type="button" className="icon-button" aria-label={t("Cerrar")} onClick={onClose} disabled={busy}><X size={18} /></button>
      </div>
      <div className="settings-content">
        <div className="account-list">{accounts.map((account) => <AccountCard key={account.id} account={account} showBadge={accounts.length > 1} busy={busy} onEdit={() => edit(account)}
          onRemove={() => { if (window.confirm(tf("¿Eliminar la cuenta «{name}»?", { name: account.label }))) remove.mutate(account); }} />)}</div>
        {editing === null ? <button type="button" className="button primary account-add" onClick={() => edit("new")}><Plus size={15} /> {t("Nueva cuenta")}</button> :
          <form className="account-form" onSubmit={(event) => { event.preventDefault(); setError(""); save.mutate(); }}>
            <fieldset className="provider-field" disabled={editing !== "new" || busy}>
              <legend>{t("Proveedor")}</legend>
              <div className="provider-options">
                {PROVIDERS.map((option) => <label className="provider-option" key={option.id}>
                  <input type="radio" name="account-provider" value={option.id} checked={provider === option.id} onChange={() => {
                    setProvider(option.id); setToken(""); setEmail(""); setError("");
                  }} />
                  <span>{option.name}</span>
                </label>)}
              </div>
            </fieldset>
            {editing === "new" || editing.id !== 0 ? <div className="form-field"><label htmlFor="account-label">{t("Nombre")}</label>
              <input id="account-label" required maxLength={100} placeholder={PROVIDERS.find((option) => option.id === provider)?.name}
                value={label} onChange={(event) => setLabel(event.target.value)} disabled={busy} />
            </div> : null}
            {provider === "bitbucket" && <div className="form-field">
              <label htmlFor="account-email">{t("Correo de Atlassian")} <em>{t("(opcional)")}</em></label>
              <input id="account-email" type="email" autoComplete="off" maxLength={254} value={email} onChange={(event) => setEmail(event.target.value)} disabled={busy} />
            </div>}
            <div className="form-field"><div className="account-token-heading">
              <label htmlFor="account-token">{t("Token personal de acceso")}</label>
              <button type="button" className="account-help-link" aria-haspopup="dialog" onClick={() => setHelpOpen(true)}>{t("¿Cómo obtenerlo?")}</button>
            </div>
              <input id="account-token" type="password" autoComplete="off" required maxLength={1000} value={token} onChange={(event) => setToken(event.target.value)} disabled={busy} />
            </div>
            <div className="button-row"><button type="submit" className="button primary" disabled={busy || !token.trim() || (editing !== "new" && editing.id === 0 ? false : !label.trim())}>{t("Conectar")}</button>
              <button type="button" className="button soft" disabled={busy} onClick={() => { setEditing(null); setToken(""); setError(""); }}>{t("Cancelar")}</button></div>
          </form>}
        {error && <div className="callout error" role="alert">{error}</div>}
      </div>
    </section>
    {helpOpen && <AccountHelp provider={provider} onClose={() => setHelpOpen(false)} />}
  </div>;
}
