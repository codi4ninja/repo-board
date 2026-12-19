import { clearToken, getAuth, hasAuth, saveAuth } from "./crypto.js";
import { MAX_FILE_BYTES } from "./limits.js";

export { MAX_FILE_BYTES } from "./limits.js";

const apiHeaders = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "Repo-Board",
};

type GitHubResponse<T> = { data?: T; errors?: Array<{ message: string }> };

const SESSION_EXPIRED = "El token de GitHub no es válido, ha caducado o se ha revocado. Conecta la cuenta de nuevo.";
const ENV_TOKEN_INVALID = "El GITHUB_TOKEN del archivo .env no es válido, ha caducado o se ha revocado.";

export type GitHubCredential = { token: string };

// Un GITHUB_TOKEN en el entorno tiene prioridad y nunca se guarda en la base de datos.
export function tokenSource(): "env" | "stored" | null {
  if (process.env.GITHUB_TOKEN) return "env";
  return hasAuth() ? "stored" : null;
}

export function getToken(): string | null {
  return process.env.GITHUB_TOKEN || getAuth()?.accessToken || null;
}

function rejectToken(credential?: GitHubCredential): never {
  if (credential) throw new Error(SESSION_EXPIRED);
  if (process.env.GITHUB_TOKEN) throw new Error(ENV_TOKEN_INVALID);
  clearToken();
  throw new Error(SESSION_EXPIRED);
}

export async function verifyGitHubToken(token: string): Promise<{ login: string; avatar_url: string }> {
  const response = await fetch("https://api.github.com/user", { headers: { ...apiHeaders, Authorization: `Bearer ${token}` } });
  if (response.status === 401) throw Object.assign(new Error("GitHub no acepta este token: es incorrecto, ha caducado o se ha revocado."), { statusCode: 422 });
  if (!response.ok) throw new Error(`GitHub respondió con HTTP ${response.status}.`);
  return await response.json() as { login: string; avatar_url: string };
}

export async function githubAccountDetails(credential: GitHubCredential): Promise<{ login: string; expiresAt: string | null }> {
  const headers = { ...apiHeaders, Authorization: `Bearer ${credential.token}` };
  const response = await fetch("https://api.github.com/user", { headers, redirect: "manual", signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`GitHub respondió con HTTP ${response.status}.`);
  const user = await response.json() as { login: string };
  const expiration = response.headers.get("GitHub-Authentication-Token-Expiration");
  const expiryDate = expiration ? new Date(expiration) : null;
  if (expiryDate && Number.isNaN(expiryDate.getTime())) throw new Error("GitHub devolvió una fecha de caducidad no válida.");
  return { login: user.login, expiresAt: expiryDate?.toISOString() ?? null };
}

export async function connectWithToken(token: string): Promise<{ login: string }> {
  const user = await verifyGitHubToken(token);
  saveAuth({ accessToken: token, refreshToken: null, expiresAt: null });
  return { login: user.login };
}

export async function githubRequest<T>(path: string, init: RequestInit = {}, credential?: GitHubCredential): Promise<T> {
  const token = credential ? credential.token : getToken();
  if (!token) throw new Error("Conecta una cuenta de GitHub para continuar.");
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { ...apiHeaders, Authorization: `Bearer ${token}`, ...init.headers },
  });
  if (response.status === 401) rejectToken(credential);
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string };
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(response.headers.get("x-ratelimit-reset") ?? 0) * 1000;
      throw new Error(`Límite de GitHub alcanzado. Reintento después de ${new Date(reset).toLocaleTimeString()}.`);
    }
    throw new Error(body.message ?? `GitHub respondió con HTTP ${response.status}.`);
  }
  if (response.status === 204) return undefined as T;
  return await response.json() as T;
}

const repositoryQuery = `query RepoBoardRepository($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    id name owner { login } url defaultBranchRef { name }
    refs(refPrefix: "refs/heads/", first: 100, orderBy: {field: ALPHABETICAL, direction: ASC}) {
      nodes {
        name target { ... on Commit { committedDate author { name user { login } } } }
        associatedPullRequests(first: 10, states: [OPEN, CLOSED, MERGED], orderBy: {field: CREATED_AT, direction: DESC}) {
          nodes { number title url state isDraft mergedAt headRefName author { login avatarUrl } }
        }
      }
    }
    branchProtectionRules(first: 100) { nodes { pattern } }
    pullRequests(first: 100, states: OPEN, orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes {
        number title url createdAt updatedAt isDraft headRefName
        author { login avatarUrl }
        reviewDecision
        mergeable
        mergeStateStatus
        reviews(last: 20) { nodes { author { login } state submittedAt } }
        statusCheckRollup {
          state
          contexts(first: 20) {
            nodes {
              ... on CheckRun { name conclusion status }
              ... on StatusContext { context state }
            }
          }
        }
      }
    }
    closedPullRequests: pullRequests(first: 100, states: [CLOSED, MERGED], orderBy: {field: UPDATED_AT, direction: DESC}) {
      nodes { number title url updatedAt headRefName mergedAt author { login } }
    }
  }
}`;

export type PullRequest = {
  number: number;
  title: string;
  url: string;
  createdAt: string;
  updatedAt: string;
  isDraft: boolean;
  headRefName: string;
  author: { login: string; avatarUrl: string } | null;
  reviewDecision: string | null;
  mergeable: string;
  mergeStateStatus: string;
  ci: string;
};

export type Branch = {
  name: string;
  lastCommitAt: string | null;
  lastCommitAuthor: string | null;
  protected: boolean;
  cicd: boolean;
  staleReason: string | null;
  staleKind: "merged" | "closed" | "inactive" | null;
  associatedPullRequests: Array<{ number: number; state: string; isDraft: boolean; mergedAt: string | null }>;
};

export type RepositorySnapshot = {
  remoteId?: string;
  owner: string;
  name: string;
  url: string;
  defaultBranch: string;
  pullRequests: PullRequest[];
  closedPullRequests: Array<{ number: number; title: string; url: string; headRefName: string; mergedAt: string | null; author?: { login: string } | null }>;
  branches: Branch[];
  protectionAvailable?: boolean;
};

type RepositoryData = {
  id?: string;
  name: string;
  owner: { login: string };
  url: string;
  defaultBranchRef: { name: string } | null;
  refs: { nodes: Array<{
    name: string;
    target: { committedDate?: string; author?: { name: string | null; user: { login: string } | null } | null } | null;
    associatedPullRequests: { nodes: Branch["associatedPullRequests"] };
  }> };
  branchProtectionRules: { nodes: Array<{ pattern: string }> } | null;
  pullRequests: { nodes: Array<{
    number: number; title: string; url: string; createdAt: string; updatedAt: string;
    isDraft: boolean; headRefName: string; author: { login: string; avatarUrl: string } | null;
    reviewDecision: string | null;
    mergeable: string | null;
    mergeStateStatus: string | null;
    statusCheckRollup: { state: string | null } | null;
  }> };
  closedPullRequests: { nodes: Array<{ number: number; title: string; url: string; headRefName: string; mergedAt: string | null; author?: { login: string } | null }> };
};

export function matchesBranch(pattern: string, branch: string): boolean {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".");
  return new RegExp(`^${escaped}$`).test(branch);
}

export const DEFAULT_CICD_BRANCHES = ["main", "dev", "staging", "devops/*", "devops-*"];

// Las ramas protegidas (y la rama por defecto) nunca son obsoletas ni borrables.
export function isCicdBranch(name: string, defaultBranch: string, patterns: string[]): boolean {
  return name === defaultBranch || patterns.some((pattern) => matchesBranch(pattern, name));
}

export async function fetchRepository(owner: string, name: string, staleDays: number, cicdPatterns: string[], credential?: GitHubCredential): Promise<RepositorySnapshot> {
  const token = credential ? credential.token : getToken();
  if (!token) throw new Error("Conecta una cuenta de GitHub para continuar.");
  const response = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { ...apiHeaders, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query: repositoryQuery, variables: { owner, name } }),
  });
  if (response.status === 401) rejectToken(credential);
  if (!response.ok) {
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(response.headers.get("x-ratelimit-reset") ?? 0) * 1000;
      throw new Error(`Límite de GitHub alcanzado. Reintento después de ${new Date(reset).toLocaleTimeString()}.`);
    }
    throw new Error(`GitHub respondió con HTTP ${response.status}.`);
  }
  const result = await response.json() as GitHubResponse<{ repository: RepositoryData | null }>;
  const repository = result.data?.repository;
  // Un permiso opcional que falte (p. ej. reglas de protección) no debe tumbar el repositorio entero.
  if (result.errors?.length && !repository) throw new Error(result.errors.map((error) => error.message).join("; "));
  if (!repository) throw new Error(`No se encontró el repositorio ${owner}/${name} o el token no tiene acceso a él.`);
  const defaultBranch = repository.defaultBranchRef?.name ?? "";
  const cutoff = Date.now() - staleDays * 86_400_000;
  const protectionRules = repository.branchProtectionRules?.nodes ?? [];
  const branches = repository.refs.nodes.map((ref): Branch => {
    const lastCommitAt = ref.target?.committedDate ?? null;
    const author = ref.target?.author;
    const lastCommitAuthor = author?.user?.login || author?.name || null;
    const associatedPullRequests = ref.associatedPullRequests.nodes;
    const latestPull = associatedPullRequests.reduce<Branch["associatedPullRequests"][number] | undefined>(
      (latest, pull) => !latest || pull.number > latest.number ? pull : latest, undefined,
    );
    const protectedBranch = protectionRules.some(({ pattern }) => matchesBranch(pattern, ref.name));
    const cicd = isCicdBranch(ref.name, defaultBranch, cicdPatterns);
    let staleReason: string | null = null;
    let staleKind: Branch["staleKind"] = null;
    if (!cicd && !protectedBranch) {
      if (latestPull?.state === "MERGED" || latestPull?.mergedAt) { staleReason = "PR mergeado"; staleKind = "merged"; }
      else if (latestPull?.state === "CLOSED") { staleReason = "PR cerrado"; staleKind = "closed"; }
      else if (lastCommitAt && new Date(lastCommitAt).getTime() < cutoff && associatedPullRequests.length === 0) { staleReason = `Sin PR durante ${staleDays} días`; staleKind = "inactive"; }
      else if (lastCommitAt && new Date(lastCommitAt).getTime() < cutoff) { staleReason = `Sin commits durante ${staleDays} días`; staleKind = "inactive"; }
    }
    return { name: ref.name, lastCommitAt, lastCommitAuthor, protected: protectedBranch, cicd, staleReason, staleKind, associatedPullRequests };
  });
  const pullRequests: PullRequest[] = repository.pullRequests.nodes.map((pull) => ({
    number: pull.number,
    title: pull.title,
    url: pull.url,
    createdAt: pull.createdAt,
    updatedAt: pull.updatedAt,
    isDraft: pull.isDraft,
    headRefName: pull.headRefName,
    author: pull.author,
    reviewDecision: pull.reviewDecision ?? "REVIEW_REQUIRED",
    mergeable: pull.mergeable ?? "UNKNOWN",
    mergeStateStatus: pull.mergeStateStatus ?? "UNKNOWN",
    ci: pull.statusCheckRollup?.state ?? "PENDING",
  }));
  return {
    remoteId: repository.id,
    owner: repository.owner.login,
    name: repository.name,
    url: repository.url,
    defaultBranch,
    pullRequests,
    closedPullRequests: repository.closedPullRequests.nodes,
    branches,
  };
}

export async function checkRepository(owner: string, name: string, credential?: GitHubCredential): Promise<string> {
  try {
    const repository = await githubRequest<{ node_id: string }>(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`, {}, credential);
    if (!repository.node_id) throw new Error("GitHub no devolvió el identificador del repositorio.");
    return repository.node_id;
  } catch (error) {
    if (error instanceof Error && error.message === "Not Found") {
      throw new Error("no existe o el token no tiene acceso (si es de una organización con SSO, autoriza el token para esa organización)");
    }
    throw error;
  }
}

export async function currentUser(credential?: GitHubCredential): Promise<{ login: string; avatar_url: string }> {
  return await githubRequest("/user", {}, credential);
}

export type CatalogRepository = {
  full_name: string; owner: string; avatar_url: string; private: boolean; html_url: string;
  description: string | null; language: string | null; stars: number; fork: boolean; archived: boolean; pushed_at: string | null;
};

type GitHubRepository = {
  full_name: string; private: boolean; html_url: string; description: string | null; language: string | null;
  stargazers_count: number; fork: boolean; archived: boolean; pushed_at: string | null;
  owner: { login: string; avatar_url: string };
};

export async function listUserRepositories(credential?: GitHubCredential): Promise<CatalogRepository[]> {
  const result: CatalogRepository[] = [];
  for (let page = 1; page <= 10; page++) {
    const repos = await githubRequest<GitHubRepository[]>(`/user/repos?per_page=100&page=${page}&sort=pushed&affiliation=owner,collaborator,organization_member`, {}, credential);
    result.push(...repos.map((repo) => ({
      full_name: repo.full_name, owner: repo.owner.login, avatar_url: repo.owner.avatar_url, private: repo.private,
      html_url: repo.html_url, description: repo.description, language: repo.language, stars: repo.stargazers_count,
      fork: repo.fork, archived: repo.archived, pushed_at: repo.pushed_at,
    })));
    if (repos.length < 100) break;
  }
  return result;
}

// Devuelve el contenido de texto de un archivo del repositorio, o null si no existe en esa ruta/referencia.
export async function fetchRepositoryFile(owner: string, name: string, path: string, ref: string | null, credential?: GitHubCredential): Promise<string | null> {
  const token = credential ? credential.token : getToken();
  if (!token) throw new Error("Conecta una cuenta de GitHub para continuar.");
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const query = ref ? `?ref=${encodeURIComponent(ref)}` : "";
  const response = await fetch(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/contents/${encodedPath}${query}`, {
    headers: { ...apiHeaders, Accept: "application/vnd.github.raw+json", Authorization: `Bearer ${token}` },
  });
  if (response.status === 401) rejectToken(credential);
  if (response.status === 404) return null;
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { message?: string };
    if (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0") {
      const reset = Number(response.headers.get("x-ratelimit-reset") ?? 0) * 1000;
      throw new Error(`Límite de GitHub alcanzado. Reintento después de ${new Date(reset).toLocaleTimeString()}.`);
    }
    throw new Error(body.message ?? `GitHub respondió con HTTP ${response.status}.`);
  }
  if (Number(response.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) {
    throw Object.assign(new Error("El archivo supera el máximo de 10 MB."), { statusCode: 422 });
  }
  const text = await response.text();
  if (text.length > MAX_FILE_BYTES) throw Object.assign(new Error("El archivo supera el máximo de 10 MB."), { statusCode: 422 });
  return text;
}

export async function deleteBranch(owner: string, name: string, branch: string, credential?: GitHubCredential): Promise<void> {
  await githubRequest(`/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/git/refs/heads/${branch.split("/").map(encodeURIComponent).join("/")}`, { method: "DELETE" }, credential);
}
