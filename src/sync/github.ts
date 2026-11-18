/**
 * Minimal GitHub Contents API client for the sync file.
 *
 * Security: the token is only ever placed in the Authorization header. Error
 * messages are fixed German texts; they never contain the token, headers,
 * request bodies, response bodies or the original fetch error (no `cause`).
 */

import { validateSyncConfig, type SyncConfig } from './config';
export type { SyncConfig } from './config';

export class AuthError extends Error {
  constructor(message = 'Token ungültig oder abgelaufen') { super(message); this.name = 'AuthError'; }
}
export class NotFoundError extends Error {
  constructor(message = 'Repository, Branch oder Datei nicht gefunden') { super(message); this.name = 'NotFoundError'; }
}
export class ConflictError extends Error {
  constructor(message = 'Die Datei wurde zwischenzeitlich geändert oder GitHub hat die Änderung abgelehnt (z. B. geschützter Branch). Bitte erneut synchronisieren.') { super(message); this.name = 'ConflictError'; }
}
export class RateLimitError extends Error {
  constructor(message = 'GitHub-Limit erreicht. Bitte später erneut versuchen.') { super(message); this.name = 'RateLimitError'; }
}
/** GitHub answered with something unusable (e.g. invalid UTF-8). */
export class ResponseError extends Error {
  constructor(message = 'Antwort von GitHub ist ungültig.') { super(message); this.name = 'ResponseError'; }
}
/** The repo/path/branch/token handed to the gateway is malformed. Never mentions the values. */
export class ConfigError extends Error {
  constructor(message = 'Die Konfiguration für den Abgleich ist ungültig.') { super(message); this.name = 'ConfigError'; }
}
export class NetworkError extends Error {
  constructor(message = 'Keine Verbindung zu GitHub (offline?)') { super(message); this.name = 'NetworkError'; }
}

export interface GitHubGateway {
  /** null = file does not exist. */
  getFile(): Promise<{ content: string; sha: string } | null>;
  /** Throws ConflictError on 409/422 (stale sha). */
  putFile(content: string, sha: string | null, message: string): Promise<{ sha: string }>;
  /** Repo reachable, push permission, branch exists; otherwise a typed error. */
  test(): Promise<void>;
}

const API = 'https://api.github.com';
const ACCEPT_JSON = 'application/vnd.github+json';
const ACCEPT_RAW = 'application/vnd.github.raw+json';
const CHUNK = 0x8000;

/** UTF-8 string → base64 (chunked, safe for large inputs). */
export function encodeBase64Utf8(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

/** base64 (whitespace/newlines tolerated, as returned by the API) → UTF-8 string. */
export function decodeBase64Utf8(b64: string): string {
  const bin = atob(b64.replace(/\s+/g, ''));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

const segments = (s: string): string[] => s.split('/').filter((p) => p.length > 0).map(encodeURIComponent);

type Op = 'get' | 'put' | 'repo' | 'branch';

function errorFor(status: number, op: Op, branch: string): Error {
  if (status === 401) return new AuthError('Token ungültig oder abgelaufen');
  if (status === 429) return new RateLimitError();
  if (status === 403) return new AuthError('Keine Berechtigung oder Limit erreicht');
  if (status === 404) {
    if (op === 'repo') return new NotFoundError('Repository nicht gefunden oder Token hat keinen Zugriff');
    if (op === 'branch') return new NotFoundError(`Branch „${branch}“ nicht gefunden`);
    if (op === 'put') return new NotFoundError();
  }
  if (op === 'put' && (status === 409 || status === 422)) return new ConflictError();
  return new Error(`GitHub-Fehler ${status}`);
}

export function createGitHubGateway(cfg: SyncConfig, token: string, fetchFn: typeof fetch = (...a) => fetch(...a)): GitHubGateway {
  const checked = validateSyncConfig({ ...cfg, token });
  // A token with surrounding whitespace is rejected as well (not silently trimmed): Headers would throw.
  if (!checked.ok || checked.token !== token) throw new ConfigError();
  const repoUrl = `${API}/repos/${segments(cfg.repo).join('/')}`;
  const contentsUrl = `${repoUrl}/contents/${segments(cfg.path).join('/')}`;
  const branchUrl = `${repoUrl}/branches/${encodeURIComponent(cfg.branch)}`;

  const headers = (accept: string, extra: Record<string, string> = {}): Record<string, string> => ({
    Accept: accept,
    Authorization: `Bearer ${token}`,
    ...extra,
  });

  async function call(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchFn(url, { ...init, cache: 'no-store' });
    } catch {
      // Deliberately drop the original error: it may echo request details.
      throw new NetworkError();
    }
  }

  async function readJson(res: Response): Promise<Record<string, unknown>> {
    let v: unknown;
    try {
      v = await res.json();
    } catch {
      throw new ResponseError();
    }
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new ResponseError();
    return v as Record<string, unknown>;
  }

  async function readUtf8(res: Response): Promise<string> {
    let buf: ArrayBuffer;
    try {
      buf = await res.arrayBuffer();
    } catch {
      throw new NetworkError();
    }
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      throw new ResponseError();
    }
  }

  return {
    async getFile() {
      const url = `${contentsUrl}?ref=${encodeURIComponent(cfg.branch)}`;
      const res = await call(url, { method: 'GET', headers: headers(ACCEPT_JSON) });
      if (res.status === 404) return null;
      if (!res.ok) throw errorFor(res.status, 'get', cfg.branch);
      const body = await readJson(res);
      if (typeof body.sha !== 'string' || body.sha.length === 0) throw new ResponseError();
      const sha = body.sha;
      const size = typeof body.size === 'number' ? body.size : 0;
      const raw = typeof body.content === 'string' ? body.content : '';
      if (body.encoding === 'none' || (raw.trim() === '' && size > 0)) {
        // > 1 MB: the JSON variant has no content; fetch the raw body.
        const res2 = await call(url, { method: 'GET', headers: headers(ACCEPT_RAW) });
        if (!res2.ok) throw errorFor(res2.status, 'get', cfg.branch);
        return { content: await readUtf8(res2), sha };
      }
      if (body.encoding !== undefined && body.encoding !== 'base64') throw new ResponseError();
      let content: string;
      try {
        content = decodeBase64Utf8(raw);
      } catch {
        throw new ResponseError();
      }
      return { content, sha };
    },

    async putFile(content, sha, message) {
      const payload: Record<string, string> = { message, content: encodeBase64Utf8(content), branch: cfg.branch };
      if (sha !== null) payload.sha = sha;
      const res = await call(contentsUrl, {
        method: 'PUT',
        headers: headers(ACCEPT_JSON, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw errorFor(res.status, 'put', cfg.branch);
      const body = await readJson(res);
      const c = body.content as { sha?: unknown } | null | undefined;
      if (!c || typeof c.sha !== 'string') throw new ResponseError();
      return { sha: c.sha };
    },

    async test() {
      const res = await call(repoUrl, { method: 'GET', headers: headers(ACCEPT_JSON) });
      if (!res.ok) throw errorFor(res.status, 'repo', cfg.branch);
      const body = await readJson(res);
      const perms = body.permissions as { push?: unknown } | undefined;
      if (perms && typeof perms === 'object' && perms.push === false) throw new AuthError('Keine Schreibrechte');
      const res2 = await call(branchUrl, { method: 'GET', headers: headers(ACCEPT_JSON) });
      if (!res2.ok) throw errorFor(res2.status, 'branch', cfg.branch);
    },
  };
}
