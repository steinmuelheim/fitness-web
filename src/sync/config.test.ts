import { describe, expect, it } from 'vitest';
import { validateSyncConfig } from './config';

const ok = { repo: 'matthias/fitness-data', path: 'fitness-data.json', branch: 'main', token: 'ghp_abc123' };
const errs = (o: Partial<typeof ok>) => {
  const r = validateSyncConfig({ ...ok, ...o });
  return r.ok ? null : r.errors;
};

describe('validateSyncConfig', () => {
  it('validateSyncConfig_acceptsTypicalValues', () => {
    const r = validateSyncConfig({ repo: ' matthias/fitness-data ', path: ' daten/fitness data.json ', branch: ' feature/sync#1 ', token: '  github_pat_11AB_cd  ' });
    expect(r).toEqual({ ok: true, config: { repo: 'matthias/fitness-data', path: 'daten/fitness data.json', branch: 'feature/sync#1' }, token: 'github_pat_11AB_cd' });
    expect(validateSyncConfig(ok).ok).toBe(true);
    expect(errs({ repo: 'a_b.c-d/e.f_g-h' })).toBeNull();
  });

  it('repoFormat_rules', () => {
    for (const repo of ['', 'abc', 'a/b/c', '../x', 'x/..', './x', 'x/.', 'a b/c', 'a/b c', '/b', 'a/', 'ä/b', 'a/b?x', 'a//b']) {
      expect(errs({ repo })?.repo, repo).toBe('Format: besitzer/name');
    }
  });

  it('pathRules', () => {
    expect(errs({ path: '' })?.path).toBeTruthy();
    expect(errs({ path: '   ' })?.path).toBeTruthy();
    expect(errs({ path: '/abs.json' })?.path).toBeTruthy();
    expect(errs({ path: 'a/../b.json' })?.path).toBeTruthy();
    expect(errs({ path: '..' })?.path).toBeTruthy();
    expect(errs({ path: 'a\\b.json' })?.path).toBeTruthy();
    expect(errs({ path: 'a\nb.json' })?.path).toBeTruthy();
    expect(errs({ path: 'a\u0000b' })?.path).toBeTruthy();
    expect(errs({ path: 'a\u007fb' })?.path).toBeTruthy();
    expect(errs({ path: 'x'.repeat(201) })?.path).toBeTruthy();
    expect(errs({ path: 'x'.repeat(200) })).toBeNull();
    expect(errs({ path: 'a/..b/c..json' })).toBeNull();
  });

  it('branchRules', () => {
    expect(errs({ branch: '' })?.branch).toBeTruthy();
    expect(errs({ branch: '  ' })?.branch).toBeTruthy();
    expect(errs({ branch: 'a b' })?.branch).toBeTruthy();
    expect(errs({ branch: 'a\tb' })?.branch).toBeTruthy();
    expect(errs({ branch: 'a\u0001b' })?.branch).toBeTruthy();
    expect(errs({ branch: 'b'.repeat(101) })?.branch).toBeTruthy();
    expect(errs({ branch: 'b'.repeat(100) })).toBeNull();
    expect(errs({ branch: 'release/1.0' })).toBeNull();
  });

  it('tokenTrimmedAndAsciiOnly', () => {
    expect(errs({ token: '' })?.token).toBeTruthy();
    expect(errs({ token: '   ' })?.token).toBeTruthy();
    for (const token of ['ghp_a b', 'ghp_a\nb', 'ghp_\tb', 'ghp_äb', 'ghp_💪', 'ghp_\u0000']) {
      expect(errs({ token })?.token, JSON.stringify(token)).toBe('Token enthält ungültige Zeichen');
    }
    const r = validateSyncConfig({ ...ok, token: '\n ghp_x1 \n' });
    expect(r.ok && r.token).toBe('ghp_x1');
  });

  it('errorsAreFieldSpecific', () => {
    expect(errs({ repo: 'bad' })).toEqual({ repo: 'Format: besitzer/name' });
    expect(Object.keys(errs({ path: '/x' })!)).toEqual(['path']);
    expect(Object.keys(errs({ branch: '' })!)).toEqual(['branch']);
    expect(Object.keys(errs({ token: 'ä' })!)).toEqual(['token']);
    const all = errs({ repo: '', path: '', branch: '', token: '' })!;
    expect(Object.keys(all).sort()).toEqual(['branch', 'path', 'repo', 'token']);
    // never echoes the input
    expect(JSON.stringify(errs({ repo: 'SECRETREPO', token: 'tök€n' }))).not.toMatch(/SECRETREPO|tök/);
  });

  it('branchRules_dotsAndRefChars', () => {
    for (const branch of ['.', '..', 'a..b', 'a~b', 'a^b', 'a:b', 'a?b', 'a*b', 'a[b', 'a\\b', 'a/', 'a.', 'a.lock', 'a@{b', '-a']) {
      expect(errs({ branch })?.branch, branch).toBeTruthy();
    }
    for (const branch of ['main', 'feature/x-1', 'v1.2', 'a@b', 'a.lockx']) expect(errs({ branch }), branch).toBeNull();
  });

  it('pathRules_trailingSlashEmptyAndDotSegments', () => {
    for (const path of ['a/', 'a//b', './a', 'a/./b', 'a/..', 'a/']) expect(errs({ path })?.path, path).toBeTruthy();
    expect(errs({ path: 'a/b.json' })).toBeNull();
  });

  it('repoRules_dotGitSuffix', () => {
    expect(errs({ repo: 'me/fit.git' })?.repo).toBe('Ohne .git angeben');
    expect(errs({ repo: 'me.git/fit' })?.repo).toBe('Ohne .git angeben');
    expect(errs({ repo: 'me/git' })).toBeNull();
    expect(errs({ repo: 'me/fit.github' })).toBeNull();
  });
});
