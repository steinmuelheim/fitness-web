import { useCallback, useEffect, useRef, useState } from 'react';
import { useRepo } from '../../app/RepoContext';
import type { FitnessRepository } from '../../data/repository';
import { validateSyncConfig, type SyncConfig } from '../../sync/config';
import {
  AuthError, ConfigError, ConflictError, createGitHubGateway, NetworkError, NotFoundError,
  RateLimitError, ResponseError, ServerError, SyncTimeoutError, type GitHubGateway,
} from '../../sync/github';
import { LAST_SYNC_AT, runSync, SyncDataError } from '../../sync/syncService';

export const CONFIG_KEY = 'syncConfig';
export const TOKEN_KEY = 'githubToken';
export const DEFAULTS = { repo: '', path: 'fitness-data.json', branch: 'main', device: 'Browser' };
export const MAX_DEVICE = 40;

export type GatewayFactory = (config: SyncConfig, token: string) => GitHubGateway;
export type SyncField = 'repo' | 'path' | 'branch' | 'device' | 'token';
export interface SyncForm { repo: string; path: string; branch: string; device: string; token: string }
export type Message = { kind: 'ok' | 'error'; id: 'saved' | 'test' | 'sync' | 'cleared' | 'error'; text: string };
type Op = 'save' | 'test' | 'sync' | 'clear' | null;

export const GENERIC_FAILURE = 'Abgleich fehlgeschlagen.';

/** Local `dd.MM.yyyy HH:mm`. */
export function formatLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const DETAIL_PATTERNS = [
  /^Keine gültige JSON-Datei$/, /^Ungültige Exportdatei: Objekt erwartet$/, /^Keine formatVersion in der Datei$/,
  /^Nicht unterstützte formatVersion \d+ \(erwartet 1 oder 2\)$/,
  /^[\w.[\]]{1,80}: (Objekt erwartet|Liste erwartet|Text erwartet|nicht leere id erwartet|true\/false erwartet|ganze Zahl >= 0 erwartet|Zahl >= 0 oder null erwartet|Text oder null erwartet)$/,
  /^[\w.[\]]{1,80}: (ungültiger Zeitpunkt|ungültiges Datum|unbekannte Muskelgruppe|unbekannte Art)$/,
  /^Training .{1,80}: doppelte Satz-IDs$/,
];
const FALLBACK_DETAIL = 'Der Inhalt entspricht nicht dem erwarteten Format';

/** Only known parser phrases pass; values quoted from the file (in parentheses) and anything else are dropped. */
function sanitiseDetail(raw: string): string {
  const d = raw.replace(/\s*\([^)]*\)(?=$)/, (m) => (/^\s*\(erwartet 1 oder 2\)$/.test(m) ? m : '')).replace(/\.+$/, '');
  const hit = DETAIL_PATTERNS.find(r => r.test(d));
  if (!hit) return FALLBACK_DETAIL;
  if (/^Training /.test(d)) return 'doppelte Satz-IDs in einem Training';
  return d;
}

/**
 * Fixed German text per error class, defined here. The error's own message is NEVER used (it could contain
 * a token or URL); only structured properties (reason, scope) and sanitised parser phrases are read.
 */
export function describeSyncError(e: unknown, ctx: { branch?: string } = {}): string {
  if (e instanceof SyncTimeoutError) return 'Zeitüberschreitung bei GitHub. Bitte erneut versuchen.';
  if (e instanceof NetworkError) return 'Keine Verbindung zu GitHub. Bist du offline?';
  if (e instanceof ServerError) return `GitHub ist gerade nicht erreichbar (Fehler ${Number.isInteger(e.status) ? e.status : ''}). Bitte später erneut versuchen.`;
  if (e instanceof SyncDataError) {
    if (e.message.startsWith('Die zusammengeführten Daten')) return 'Die zusammengeführten Daten sind ungültig. Es wurde nichts verändert.';
    const prefix = 'Die Sync-Datei auf GitHub ist ungültig:';
    const detail = e.message.startsWith(prefix) ? sanitiseDetail(e.message.slice(prefix.length).trim()) : FALLBACK_DETAIL;
    return `Die Datei im GitHub-Repository ist ungültig: ${detail}. Es wurde nichts verändert.`;
  }
  if (e instanceof AuthError) {
    if (e.reason === 'forbidden') return 'Keine Berechtigung oder Limit erreicht';
    if (e.reason === 'readonly') return 'Keine Schreibrechte';
    return 'Token ungültig oder abgelaufen';
  }
  if (e instanceof NotFoundError) {
    if (e.scope === 'repo') return 'Repository nicht gefunden oder Token hat keinen Zugriff';
    if (e.scope === 'branch') return ctx.branch ? `Branch „${ctx.branch}“ nicht gefunden` : 'Branch nicht gefunden';
    return 'Repository, Branch oder Datei nicht gefunden';
  }
  if (e instanceof ConflictError) {
    return 'Die Datei wurde zwischenzeitlich geändert oder GitHub hat die Änderung abgelehnt (z. B. geschützter Branch). Bitte erneut synchronisieren.';
  }
  if (e instanceof RateLimitError) return 'GitHub-Limit erreicht. Bitte später erneut versuchen.';
  if (e instanceof ResponseError) return 'Antwort von GitHub ist ungültig.';
  if (e instanceof ConfigError) return 'Die Konfiguration für den Abgleich ist ungültig.';
  return GENERIC_FAILURE;
}

function parseSaved(raw: string | null): { repo: string; path: string; branch: string; deviceName: string } | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Record<string, unknown>;
    if (typeof v !== 'object' || v === null) return null;
    const s = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : '');
    return { repo: s('repo'), path: s('path'), branch: s('branch'), deviceName: s('deviceName') };
  } catch { return null; }
}

export interface UseSyncOptions {
  gatewayFactory?: GatewayFactory;
  /** True while another operation (data import/export) runs. */
  externalBusy?: boolean;
  onBusyChange?: (busy: boolean) => void;
}

export function useSync({ gatewayFactory = createGitHubGateway, externalBusy = false, onBusyChange }: UseSyncOptions) {
  const repo: FitnessRepository = useRepo();
  const [form, setForm] = useState<SyncForm>({ ...DEFAULTS, token: '' });
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState<{ config: SyncConfig; deviceName: string } | null>(null);
  const [hasToken, setHasToken] = useState(false);
  const [lastSync, setLastSync] = useState<string | null>(null);
  const [errors, setErrors] = useState<Partial<Record<SyncField, string>>>({});
  const [message, setMessage] = useState<Message | null>(null);
  const [op, setOp] = useState<Op>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const mounted = useRef(true);
  const opRef = useRef<Op>(null); // synchronous guard: a second tap in the same tick sees it
  const externalRef = useRef(externalBusy);
  externalRef.current = externalBusy;
  const busyCb = useRef(onBusyChange);
  busyCb.current = onBusyChange;

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useEffect(() => {
    busyCb.current?.(op !== null);
    return () => { if (op !== null) busyCb.current?.(false); };
  }, [op]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cfgRaw, token, last] = await Promise.all([repo.getMeta(CONFIG_KEY), repo.getSecret(TOKEN_KEY), repo.getMeta(LAST_SYNC_AT)]);
        if (cancelled) return;
        const c = parseSaved(cfgRaw);
        if (c) {
          setForm({ repo: c.repo, path: c.path || DEFAULTS.path, branch: c.branch || DEFAULTS.branch, device: c.deviceName || DEFAULTS.device, token: '' });
          const v = validateSyncConfig({ repo: c.repo, path: c.path, branch: c.branch, token: 'x' });
          if (v.ok) setSaved({ config: v.config, deviceName: c.deviceName.trim() || DEFAULTS.device });
        }
        setHasToken(typeof token === 'string' && token !== '');
        setLastSync(last);
      } catch {
        if (!cancelled) setMessage({ kind: 'error', id: 'error', text: 'Einstellungen konnten nicht geladen werden.' });
      } finally {
        if (!cancelled) setLoaded(true);
      }
    })();
    return () => { cancelled = true; };
  }, [repo]);

  const set = useCallback((k: keyof SyncForm, v: string) => {
    setForm(f => ({ ...f, [k]: v }));
    setErrors(e => (e[k] ? { ...e, [k]: undefined } : e));
  }, []);

  /** Runs one exclusive operation; returns without effect when another one (or an import/export) is running. */
  const exclusive = async (name: Exclude<Op, null>, fn: () => Promise<void>) => {
    if (opRef.current !== null || externalRef.current) return;
    opRef.current = name;
    setOp(name);
    try {
      await fn();
    } finally {
      opRef.current = null;
      if (mounted.current) setOp(null);
    }
  };
  const show = (m: Message | null) => { if (mounted.current) setMessage(m); };

  const canSync = loaded && saved !== null && hasToken;
  const disabled = op !== null || externalBusy;

  const save = () => exclusive('save', async () => {
    const device = form.device.trim();
    const tokenInput = form.token.trim();
    const v = validateSyncConfig({ repo: form.repo, path: form.path, branch: form.branch, token: tokenInput === '' && hasToken ? 'x' : form.token });
    const errs: Partial<Record<SyncField, string>> = v.ok ? {} : { ...v.errors };
    if (device.length > MAX_DEVICE) errs.device = `Höchstens ${MAX_DEVICE} Zeichen.`;
    if (Object.values(errs).some(Boolean) || !v.ok) { if (mounted.current) { setErrors(errs); setMessage(null); } return; }
    const deviceName = device === '' ? DEFAULTS.device : device;
    try {
      await repo.setMeta(CONFIG_KEY, JSON.stringify({ ...v.config, deviceName }));
      if (tokenInput !== '') await repo.setSecret(TOKEN_KEY, v.token);
    } catch {
      show({ kind: 'error', id: 'error', text: 'Speichern fehlgeschlagen. Bitte erneut versuchen.' });
      return;
    }
    if (!mounted.current) return;
    setErrors({});
    setSaved({ config: v.config, deviceName });
    if (tokenInput !== '') setHasToken(true);
    setForm(f => ({ ...f, repo: v.config.repo, path: v.config.path, branch: v.config.branch, device: deviceName, token: '' }));
    setMessage({ kind: 'ok', id: 'saved', text: 'Gespeichert.' });
  });

  const withGateway = async (): Promise<{ gateway: GitHubGateway; deviceName: string } | null> => {
    const token = await repo.getSecret(TOKEN_KEY);
    if (!saved || !token) { show({ kind: 'error', id: 'error', text: 'Bitte zuerst Repository und Token speichern.' }); return null; }
    return { gateway: gatewayFactory(saved.config, token), deviceName: saved.deviceName };
  };

  /** Never lets a message through that contains the stored token. */
  const safeText = async (e: unknown): Promise<string> => {
    const text = describeSyncError(e, { branch: saved?.config.branch });
    try {
      const token = await repo.getSecret(TOKEN_KEY);
      if (token && text.includes(token)) return GENERIC_FAILURE;
    } catch { /* keep text */ }
    return text;
  };

  const test = () => exclusive('test', async () => {
    show(null);
    try {
      const g = await withGateway();
      if (!g) return;
      await g.gateway.test();
      show({ kind: 'ok', id: 'test', text: 'Verbindung erfolgreich: Repository und Branch gefunden. Schreibrechte werden erst beim Abgleich endgültig geprüft.' });
    } catch (e) {
      show({ kind: 'error', id: 'error', text: await safeText(e) });
    }
  });

  const sync = () => exclusive('sync', async () => {
    show(null);
    try {
      const g = await withGateway();
      if (!g) return;
      const r = await runSync(repo, g.gateway, g.deviceName);
      if (mounted.current) setLastSync(r.at);
      const counts = `${r.downloadedWorkouts} Trainings geladen, ${r.uploadedWorkouts} hochgeladen`;
      show({ kind: 'ok', id: 'sync', text: r.downloadedWorkouts === 0 && r.uploadedWorkouts === 0 ? `Alles aktuell (${counts})` : counts });
    } catch (e) {
      show({ kind: 'error', id: 'error', text: await safeText(e) });
    }
  });

  const clearToken = () => exclusive('clear', async () => {
    if (mounted.current) setConfirmClear(false);
    try {
      await repo.setSecret(TOKEN_KEY, null);
    } catch {
      show({ kind: 'error', id: 'error', text: 'Token konnte nicht gelöscht werden.' });
      return;
    }
    if (!mounted.current) return;
    setHasToken(false);
    setForm(f => ({ ...f, token: '' }));
    setMessage({ kind: 'ok', id: 'cleared', text: 'Token gelöscht. Der Abgleich ist deaktiviert.' });
  });

  return {
    form, set, errors, message, op, loaded, hasToken, canSync, disabled, lastSync,
    confirmClear, askClear: () => setConfirmClear(true), cancelClear: () => setConfirmClear(false),
    save, test, sync, clearToken,
  };
}
