/** Validation of the user-entered sync settings. Messages are fixed German texts and never echo the input. */
export interface SyncConfig { repo: string /* 'besitzer/name' */; path: string; branch: string }

export type SyncConfigField = 'repo' | 'path' | 'branch' | 'token';
export type SyncConfigErrors = Partial<Record<SyncConfigField, string>>;

const REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001f\u007f-\u009f]/;
const WS_RE = /\s/;
const TOKEN_RE = /^[\x21-\x7e]+$/;

export const MAX_PATH = 200;
export const MAX_BRANCH = 100;

export function validateSyncConfig(input: { repo: string; path: string; branch: string; token: string }):
  { ok: true; config: SyncConfig; token: string } | { ok: false; errors: SyncConfigErrors } {
  const errors: SyncConfigErrors = {};
  const repo = input.repo.trim();
  const path = input.path.trim();
  const branch = input.branch.trim();
  const token = input.token.trim();

  if (!REPO_RE.test(repo) || repo.split('/').some(s => s === '.' || s === '..')) errors.repo = 'Format: besitzer/name';
  else if (repo.split('/').some(s => s.toLowerCase().endsWith('.git'))) errors.repo = 'Ohne .git angeben';

  if (path === '') errors.path = 'Bitte einen Dateipfad angeben.';
  else if (path.startsWith('/')) errors.path = 'Der Pfad darf nicht mit / beginnen.';
  else if (path.endsWith('/')) errors.path = 'Der Pfad darf nicht mit / enden.';
  else if (path.split('/').some(seg => seg === '')) errors.path = 'Der Pfad darf keine leeren Abschnitte enthalten.';
  else if (path.split('/').some(seg => seg === '.' || seg === '..')) errors.path = 'Der Pfad darf kein „.“ oder „..“ als Abschnitt enthalten.';
  else if (path.includes('\\')) errors.path = 'Der Pfad darf keinen Backslash enthalten.';
  else if (CONTROL_RE.test(path)) errors.path = 'Der Pfad enthält ungültige Zeichen.';
  else if (path.length > MAX_PATH) errors.path = `Der Pfad ist zu lang (höchstens ${MAX_PATH} Zeichen).`;

  if (branch === '') errors.branch = 'Bitte einen Branch angeben.';
  else if (WS_RE.test(branch) || CONTROL_RE.test(branch)) errors.branch = 'Der Branch enthält ungültige Zeichen.';
  else if (branch === '.' || branch === '..' || branch.includes('..') || /[~^:?*[\\]/.test(branch) || branch.endsWith('/')
    || branch.endsWith('.') || branch.endsWith('.lock') || branch.includes('@{') || branch.startsWith('-')) errors.branch = 'Der Branch-Name ist ungültig.';
  else if (branch.length > MAX_BRANCH) errors.branch = `Der Branch-Name ist zu lang (höchstens ${MAX_BRANCH} Zeichen).`;

  if (token === '') errors.token = 'Bitte einen Token angeben.';
  else if (!TOKEN_RE.test(token)) errors.token = 'Token enthält ungültige Zeichen';

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, config: { repo, path, branch }, token };
}
