import { z } from "zod";
import { sqlite } from "./db.js";
import { decrypt, encrypt } from "./crypto.js";
import { getToken, githubAccountDetails, tokenSource, verifyGitHubToken } from "./github.js";
import { currentBitbucketUser, type BitbucketCredential } from "./bitbucket.js";

export type Provider = "github" | "bitbucket";
export type Account = { id: number; provider: Provider; label: string; login: string; avatarUrl: string; source: "env" | "stored"; connected: boolean };
type AccountRow = { id: number; provider: Provider; label: string; login: string; avatar_url: string; token: string };

function publicAccount(row: AccountRow): Account {
  return { id: row.id, provider: row.provider, label: row.label, login: row.login, avatarUrl: row.avatar_url, source: "stored", connected: true };
}

export function listAccounts(): Account[] {
  const rows = sqlite.prepare("SELECT id, provider, label, login, avatar_url, token FROM accounts ORDER BY id").all() as AccountRow[];
  const result = rows.map(publicAccount);
  const source = tokenSource();
  const legacyUsed = sqlite.prepare("SELECT 1 FROM repos WHERE account_id = 0 UNION ALL SELECT 1 FROM data_sources WHERE kind = 'github' AND account_id = 0 LIMIT 1").get();
  if (source || legacyUsed) {
    result.unshift({ id: 0, provider: "github", label: "GitHub", login: "", avatarUrl: "", source: source ?? "stored", connected: Boolean(source) });
  }
  return result;
}

const bitbucketBasic = z.object({ email: z.email(), token: z.string().min(1) });

export function accountCredential(id: number): { provider: "github"; token: string } | ({ provider: "bitbucket" } & BitbucketCredential) {
  if (id === 0) {
    const token = getToken();
    if (!token) throw Object.assign(new Error("La cuenta de GitHub necesita volver a conectarse."), { statusCode: 401 });
    return { provider: "github", token };
  }
  const row = sqlite.prepare("SELECT provider, token FROM accounts WHERE id = ?").get(id) as Pick<AccountRow, "provider" | "token"> | undefined;
  if (!row) throw Object.assign(new Error("No se encontró la cuenta."), { statusCode: 404 });
  const token = decrypt(row.token);
  if (row.provider === "bitbucket" && token.startsWith("{")) {
    return { provider: "bitbucket", ...bitbucketBasic.parse(JSON.parse(token)) };
  }
  return { provider: row.provider, token };
}

export async function accountDetails(id: number): Promise<{ login: string | null; expiresAt: string | null }> {
  const credential = accountCredential(id);
  return credential.provider === "github"
    ? githubAccountDetails(credential)
    : { login: null, expiresAt: null };
}

export async function saveAccount(provider: Provider, label: string, token: string, id?: number, email?: string): Promise<Account> {
  const existing = id === undefined ? undefined : sqlite.prepare("SELECT id, provider FROM accounts WHERE id = ?").get(id) as Pick<AccountRow, "id" | "provider"> | undefined;
  if (id !== undefined && (!existing || existing.provider !== provider)) {
    throw Object.assign(new Error("No se encontró la cuenta."), { statusCode: 404 });
  }
  const user = provider === "github" ? await verifyGitHubToken(token) : await currentBitbucketUser({ token, email });
  const encrypted = encrypt(provider === "bitbucket" && email ? JSON.stringify({ email, token }) : token);
  const now = new Date().toISOString();
  let accountId = id;
  if (accountId === undefined) {
    const result = sqlite.prepare("INSERT INTO accounts (provider, label, login, avatar_url, token, updated_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(provider, label, user.login, user.avatar_url, encrypted, now);
    accountId = Number(result.lastInsertRowid);
  } else {
    sqlite.prepare("UPDATE accounts SET label = ?, login = ?, avatar_url = ?, token = ?, updated_at = ? WHERE id = ?")
      .run(label, user.login, user.avatar_url, encrypted, now, accountId);
  }
  const row = sqlite.prepare("SELECT id, provider, label, login, avatar_url, token FROM accounts WHERE id = ?").get(accountId) as AccountRow;
  return publicAccount(row);
}

export function deleteAccount(id: number): void {
  if (id === 0) throw Object.assign(new Error("La conexión original se gestiona desde la pantalla de GitHub."), { statusCode: 409 });
  const inUse = sqlite.prepare("SELECT 1 FROM repos WHERE account_id = ? UNION ALL SELECT 1 FROM data_sources WHERE account_id = ? LIMIT 1").get(id, id);
  if (inUse) throw Object.assign(new Error("La cuenta está asociada a repositorios o fuentes; quítalos antes de eliminarla."), { statusCode: 409 });
  if (!sqlite.prepare("DELETE FROM accounts WHERE id = ?").run(id).changes) {
    throw Object.assign(new Error("No se encontró la cuenta."), { statusCode: 404 });
  }
}
