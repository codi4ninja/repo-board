import { MAX_FILE_BYTES } from "./limits.js";
import { isCicdBranch, type Branch, type RepositorySnapshot } from "./github.js";

const API_URL = "https://api.bitbucket.org/2.0";
const MAX_PAGES = 100;
const TIMEOUT_MS = 15_000;

export type BitbucketCredential = { token: string; email?: string };
export type BitbucketUser = { login: string; avatar_url: string };
export type BitbucketCatalogRepository = {
  id: string;
  fullName: string;
  workspace: string;
  url: string;
  avatarUrl: string | null;
  private: boolean;
  description: string | null;
  language: string | null;
  updatedAt: string | null;
};

type Link = { href: string };
type Page<T> = { values: T[]; next?: string };
type Workspace = { workspace: { slug: string } };
type Repository = {
  uuid: string;
  full_name: string;
  is_private: boolean;
  description: string | null;
  language: string | null;
  updated_on: string | null;
  mainbranch: { name: string } | null;
  links: { html: Link; avatar?: Link };
};
type BitbucketPull = {
  id: number; title: string; state: string; draft?: boolean; created_on: string; updated_on: string;
  links: { html: Link };
  author: { display_name: string; links?: { avatar?: Link } } | null;
  source: { branch: { name: string }; commit?: { hash: string }; repository: { full_name: string } | null };
  participants?: Array<{ role?: string; approved?: boolean; state?: string | null }>;
};
type MergeabilityChecks = {
  values: Array<{ type: string; status: string; reason?: string }>;
};
type BitbucketBranch = {
  name: string;
  target: { date?: string; author?: { raw?: string; user?: { display_name?: string } } };
};
type Restriction = { branch_match_kind: string; pattern?: string; branch_type?: string };
type BranchingModel = {
  development?: { branch?: { name: string } };
  production?: { branch?: { name: string } };
  branch_types: Array<{ kind: string; prefix: string }>;
};

function apiUrl(path: string): URL {
  const url = new URL(path, `${API_URL}/`);
  if (url.protocol !== "https:" || url.host !== "api.bitbucket.org" || !url.pathname.startsWith("/2.0/") || url.username || url.password) {
    throw new Error("Bitbucket devolvió una dirección de API no válida.");
  }
  return url;
}

async function request(path: string, credential: BitbucketCredential, method = "GET"): Promise<Response> {
  if (!credential.token) throw new Error("Conecta una cuenta de Bitbucket para continuar.");
  const authorization = credential.email
    ? `Basic ${Buffer.from(`${credential.email}:${credential.token}`, "utf8").toString("base64")}`
    : `Bearer ${credential.token}`;
  const response = await fetch(apiUrl(path), {
    method,
    headers: { Accept: "application/json", Authorization: authorization, "User-Agent": "Repo-Board" },
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 401) {
    throw Object.assign(new Error("Bitbucket rechazó la autenticación (401). Revisa el token y el correo de Atlassian."), { statusCode: 401 });
  }
  if (response.status === 403 && path === "user") {
    throw Object.assign(new Error("Bitbucket denegó el acceso al perfil (403). Comprueba el permiso read:user:bitbucket."), { statusCode: 403 });
  }
  if (!response.ok && response.status !== 404) {
    const resource = apiUrl(path).pathname.split("/").slice(5).join("/") || "repositorio";
    let detail = "";
    if (response.status === 400 && response.headers.get("content-type")?.includes("application/json")) {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "error" in body && body.error &&
          typeof body.error === "object" && "message" in body.error && typeof body.error.message === "string") {
        detail = ` ${body.error.message}`;
      }
    }
    throw Object.assign(new Error(`Bitbucket respondió con HTTP ${response.status} al consultar ${resource}.${detail}`), { statusCode: response.status });
  }
  return response;
}

export async function deleteBitbucketBranch(owner: string, name: string, branch: string, credential: BitbucketCredential): Promise<void> {
  if (!branch || branch === "." || branch === "..") throw new Error("La rama de Bitbucket no es válida.");
  const response = await request(`${repoPath(owner, name)}/refs/branches/${encodeURIComponent(branch)}`, credential, "DELETE");
  if (response.status === 404) throw new Error("La rama de Bitbucket ya no existe o no tienes acceso.");
}

async function get<T>(path: string, credential: BitbucketCredential): Promise<T> {
  const response = await request(path, credential);
  if (response.status === 404) throw new Error("No se encontró el recurso de Bitbucket o el token no tiene acceso.");
  return await response.json() as T;
}

async function pages<T>(path: string, credential: BitbucketCredential): Promise<T[]> {
  const items: T[] = [];
  const visited = new Set<string>();
  let next: string | undefined = path;
  while (next) {
    const url = apiUrl(next).href;
    if (visited.has(url) || visited.size >= MAX_PAGES) throw new Error("No se pudo completar la paginación de Bitbucket.");
    visited.add(url);
    const page: Page<T> = await get(url, credential);
    if (!Array.isArray(page.values)) throw new Error("Bitbucket devolvió una página no válida.");
    items.push(...page.values);
    next = page.next;
  }
  return items;
}

function repoPath(owner: string, name: string): string {
  if (![owner, name].every((part) => part.length > 0 && part.length <= 255 && part !== "." && part !== ".." && !/[\\/\s]/.test(part))) {
    throw new Error("Indica el espacio de trabajo y el repositorio de Bitbucket.");
  }
  return `repositories/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
}

export async function currentBitbucketUser(credential: BitbucketCredential): Promise<BitbucketUser> {
  const user = await get<{ display_name: string; links: { avatar: Link } }>("user", credential);
  return { login: user.display_name, avatar_url: user.links.avatar.href };
}

export async function listBitbucketRepositories(credential: BitbucketCredential): Promise<BitbucketCatalogRepository[]> {
  const workspaces = await pages<Workspace>("user/workspaces?pagelen=100", credential);
  const repositories: BitbucketCatalogRepository[] = [];
  for (const { workspace } of workspaces) {
    const result = await pages<Repository>(`repositories/${encodeURIComponent(workspace.slug)}?pagelen=100`, credential);
    for (const repo of result) {
      repositories.push({
        id: repo.uuid, fullName: repo.full_name, workspace: workspace.slug, avatarUrl: repo.links.avatar?.href ?? null,
        private: repo.is_private, url: repo.links.html.href, description: repo.description,
        language: repo.language, updatedAt: repo.updated_on,
      });
    }
  }
  return repositories;
}

export async function checkBitbucketRepository(owner: string, name: string, credential: BitbucketCredential): Promise<string> {
  const repository = await get<Repository>(repoPath(owner, name), credential);
  if (!repository.uuid) throw new Error("Bitbucket no devolvió el identificador del repositorio.");
  return repository.uuid;
}

function restrictionMatches(restriction: Restriction, branch: string, model: BranchingModel | null): boolean {
  if (restriction.branch_match_kind === "glob" && restriction.pattern !== undefined) {
    const pattern = restriction.pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    return new RegExp(`^${pattern}$`).test(branch);
  }
  if (restriction.branch_match_kind === "branching_model" && model) {
    if (restriction.branch_type === "development" || restriction.branch_type === "production") {
      return model[restriction.branch_type]?.branch?.name === branch;
    }
    return model.branch_types.some((type) => type.kind === restriction.branch_type && branch.startsWith(type.prefix));
  }
  throw new Error("Bitbucket devolvió una restricción de rama no compatible.");
}

export async function fetchBitbucketRepository(owner: string, name: string, staleDays: number, cicdPatterns: string[], credential: BitbucketCredential): Promise<RepositorySnapshot> {
  const base = repoPath(owner, name);
  const [repo, refs, pulls] = await Promise.all([
    get<Repository>(base, credential),
    pages<BitbucketBranch>(`${base}/refs/branches?pagelen=100`, credential),
    pages<BitbucketPull>(`${base}/pullrequests?state=OPEN&state=MERGED&state=DECLINED&state=SUPERSEDED`, credential),
  ]);
  let restrictions: Restriction[] | null;
  try {
    restrictions = await pages<Restriction>(`${base}/branch-restrictions?pagelen=100`, credential);
  } catch (error) {
    if (!(error instanceof Error) || (error as Error & { statusCode?: number }).statusCode !== 403) throw error;
    restrictions = null;
  }
  const model = restrictions?.some((restriction) => restriction.branch_match_kind === "branching_model")
    ? await get<BranchingModel>(`${base}/branching-model`, credential) : null;
  const defaultBranch = repo.mainbranch?.name ?? "";
  const cutoff = Date.now() - staleDays * 86_400_000;
  const branches: Branch[] = refs.map((ref) => {
    const related = pulls.filter((pull) => pull.source.repository?.full_name === repo.full_name && pull.source.branch.name === ref.name);
    const associatedPullRequests = related.map((pull) => ({
      number: pull.id, state: pull.state === "MERGED" ? "MERGED" : pull.state === "OPEN" ? "OPEN" : "CLOSED",
      isDraft: Boolean(pull.draft), mergedAt: pull.state === "MERGED" ? pull.updated_on : null,
    }));
    const latest = associatedPullRequests.reduce<Branch["associatedPullRequests"][number] | undefined>(
      (current, pull) => !current || pull.number > current.number ? pull : current, undefined,
    );
    const protectedBranch = restrictions?.some((restriction) => restrictionMatches(restriction, ref.name, model)) ?? false;
    const cicd = isCicdBranch(ref.name, defaultBranch, cicdPatterns);
    const lastCommitAt = ref.target.date ?? null;
    let staleReason: string | null = null;
    let staleKind: Branch["staleKind"] = null;
    if (!protectedBranch && !cicd) {
      if (latest?.state === "MERGED") { staleReason = "PR mergeado"; staleKind = "merged"; }
      else if (latest?.state === "CLOSED") { staleReason = "PR cerrado"; staleKind = "closed"; }
      else if (lastCommitAt && new Date(lastCommitAt).getTime() < cutoff) {
        staleReason = `${related.length ? "Sin commits" : "Sin PR"} durante ${staleDays} días`;
        staleKind = "inactive";
      }
    }
    return {
      name: ref.name, lastCommitAt, lastCommitAuthor: ref.target.author?.user?.display_name ?? ref.target.author?.raw ?? null,
      protected: protectedBranch, cicd, staleReason, staleKind, associatedPullRequests,
    };
  });
  const openPulls = pulls.filter((pull) => pull.state === "OPEN");
  const pullRequests = await Promise.all(openPulls.map(async (pull) => {
    const [details, checks] = await Promise.all([
      get<BitbucketPull>(`${base}/pullrequests/${pull.id}`, credential),
      get<MergeabilityChecks>(`${base}/pullrequests/${pull.id}/mergeability/checks`, credential),
    ]);
    if (!Array.isArray(details.participants) || !Array.isArray(checks.values)) {
      throw new Error("Bitbucket devolvió datos de revisión o merge no válidos.");
    }
    const approved = (participant: NonNullable<BitbucketPull["participants"]>[number]) =>
      participant.approved === true || participant.state === "approved";
    const reviewers = details.participants.filter((participant) => participant.role === "REVIEWER");
    const reviewDecision = details.participants.some((participant) => participant.state === "changes_requested")
      ? "CHANGES_REQUESTED"
      : details.participants.some(approved) && reviewers.every(approved) ? "APPROVED" : "REVIEW_REQUIRED";
    const gitCheck = checks.values.find((check) => check.type === "git_mergeability_check");
    const mergeable = gitCheck?.status === "PASSED" && gitCheck.reason === "clean" ? "MERGEABLE"
      : gitCheck?.status === "FAILED" && gitCheck.reason === "conflicts" ? "CONFLICTING"
        : gitCheck?.status === "PENDING" ? "UNKNOWN" : "UNAVAILABLE";
    const hash = pull.source.repository?.full_name === repo.full_name ? pull.source.commit?.hash : undefined;
    const statuses = hash ? await pages<{ state: string }>(`${base}/commit/${encodeURIComponent(hash)}/statuses?pagelen=100`, credential) : [];
    const ci = statuses.some((status) => status.state === "FAILED") ? "FAILURE"
      : statuses.some((status) => status.state === "INPROGRESS") ? "PENDING"
        : statuses.length && statuses.every((status) => status.state === "SUCCESSFUL") ? "SUCCESS" : "UNKNOWN";
    return {
      number: pull.id, title: pull.title, url: pull.links.html.href, createdAt: pull.created_on, updatedAt: pull.updated_on,
      isDraft: Boolean(pull.draft), headRefName: pull.source.branch.name,
      author: pull.author ? { login: pull.author.display_name, avatarUrl: pull.author.links?.avatar?.href ?? "" } : null,
      reviewDecision, mergeable, mergeStateStatus: mergeable === "CONFLICTING" ? "DIRTY" : "UNKNOWN", ci,
    };
  }));
  return {
    owner, name, url: repo.links.html.href, defaultBranch, branches, pullRequests, remoteId: repo.uuid, protectionAvailable: restrictions !== null,
    closedPullRequests: pulls.filter((pull) => pull.state !== "OPEN").map((pull) => ({
      number: pull.id, title: pull.title, url: pull.links.html.href, headRefName: pull.source.branch.name,
      mergedAt: pull.state === "MERGED" ? pull.updated_on : null, author: pull.author ? { login: pull.author.display_name } : null,
    })),
  };
}

export async function fetchBitbucketFile(owner: string, name: string, path: string, ref: string | null, credential: BitbucketCredential): Promise<string | null> {
  const base = repoPath(owner, name);
  const segments = path.split("/");
  if (!path || segments.some((segment) => !segment || segment === "." || segment === "..")) {
    throw new Error("La ruta del archivo no es válida.");
  }
  let revision = ref;
  if (!revision) {
    const repo = await get<Repository>(base, credential);
    revision = repo.mainbranch?.name ?? null;
    if (!revision) throw new Error("El repositorio de Bitbucket no tiene rama principal.");
  }
  if (revision === "." || revision === "..") throw new Error("La referencia del archivo no es válida.");
  const response = await request(`${base}/src/${encodeURIComponent(revision)}/${segments.map(encodeURIComponent).join("/")}`, credential);
  if (response.status === 404) return null;
  if (Number(response.headers.get("content-length") ?? 0) > MAX_FILE_BYTES) {
    throw Object.assign(new Error("El archivo supera el máximo de 10 MB."), { statusCode: 422 });
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_FILE_BYTES) {
      await reader.cancel();
      throw Object.assign(new Error("El archivo supera el máximo de 10 MB."), { statusCode: 422 });
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}
