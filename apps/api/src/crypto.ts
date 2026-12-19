import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { dataDir, sqlite } from "./db.js";

function readEncryptionKey(path: string): Buffer | undefined {
  try {
    const key = readFileSync(path);
    if (key.length !== 32) throw new Error("La clave de cifrado de GitHub no tiene un formato válido.");
    return key;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

function getGitHubEncryptionKey(): Buffer {
  const githubAuthDir = join(dataDir, "auth", "github");
  const path = join(githubAuthDir, "encryption.key");
  const existingKey = readEncryptionKey(path);
  if (existingKey) return existingKey;

  const legacyPath = join(dataDir, "encryption.key");
  const legacyKey = readEncryptionKey(legacyPath);
  mkdirSync(githubAuthDir, { recursive: true, mode: 0o700 });
  if (legacyKey) {
    chmodSync(legacyPath, 0o600);
    renameSync(legacyPath, path);
    return legacyKey;
  }

  const key = randomBytes(32);
  writeFileSync(path, key, { flag: "wx", mode: 0o600 });
  return key;
}

const key = getGitHubEncryptionKey();

export type AuthRecord = { accessToken: string; refreshToken: string | null; expiresAt: string | null };

export function encrypt(value: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString("base64");
}

export function decrypt(value: string): string {
  const packed = Buffer.from(value, "base64");
  const decipher = createDecipheriv("aes-256-gcm", key, packed.subarray(0, 12));
  decipher.setAuthTag(packed.subarray(12, 28));
  return Buffer.concat([decipher.update(packed.subarray(28)), decipher.final()]).toString("utf8");
}

export function saveAuth(auth: AuthRecord): void {
  sqlite.prepare(
    `INSERT INTO auth (id, token, refresh_token, expires_at, scopes, updated_at) VALUES (1, ?, ?, ?, '[]', ?)
     ON CONFLICT(id) DO UPDATE SET token=excluded.token, refresh_token=excluded.refresh_token, expires_at=excluded.expires_at, scopes=excluded.scopes, updated_at=excluded.updated_at`,
  ).run(encrypt(auth.accessToken), auth.refreshToken ? encrypt(auth.refreshToken) : null, auth.expiresAt, new Date().toISOString());
}

export function getAuth(): AuthRecord | null {
  const row = sqlite.prepare("SELECT token, refresh_token, expires_at FROM auth WHERE id = 1").get() as
    { token: string; refresh_token: string | null; expires_at: string | null } | undefined;
  if (!row) return null;
  return { accessToken: decrypt(row.token), refreshToken: row.refresh_token ? decrypt(row.refresh_token) : null, expiresAt: row.expires_at };
}

export function hasAuth(): boolean {
  return Boolean(sqlite.prepare("SELECT 1 FROM auth WHERE id = 1").get());
}

export function clearToken(): void {
  sqlite.prepare("DELETE FROM auth").run();
}
