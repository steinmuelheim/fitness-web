import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AuthError, ConfigError, ServerError, SyncTimeoutError, ConflictError, NetworkError, NotFoundError, RateLimitError, ResponseError,
  createGitHubGateway, decodeBase64Utf8, encodeBase64Utf8, type SyncConfig,
} from './github';

const TOKEN = 'ghp_SECRET123';
const cfg: SyncConfig = { repo: 'matthias/fitness-data', path: 'fitness-data.json', branch: 'main' };

interface Call { url: string; method: string; headers: Record<string, string>; body: string | undefined }

type Reply = Response | (() => Response) | Error;

/** Fake fetch: answers from a queue, records every call. */
function fakeFetch(replies: Reply[]) {
  const calls: Call[] = [];
  const fn = (async (input: RequestInfo | URL, init?: RequestInit) => {
    calls.push({
      url: String(input),
      method: init?.method ?? 'GET',
      headers: { ...(init?.headers as Record<string, string>) },
      body: init?.body === undefined ? undefined : String(init.body),
    });
    const r = replies.shift();
    if (r === undefined) throw new Error('unexpected fetch');
    if (r instanceof Error) throw r;
    return typeof r === 'function' ? r() : r;
  }) as typeof fetch;
  return { fn, calls };
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const status = (s: number) => json(s, { message: 'nope', documentation_url: 'x' });

/** GitHub wraps base64 at 60 chars with '\n'. */
const wrap = (b64: string) => b64.replace(/(.{60})/g, '$1\n');

async function caught(p: Promise<unknown>): Promise<unknown> {
  try { await p; } catch (e) { return e; }
  throw new Error('expected rejection');
}

describe('base64', () => {
  it('base64_roundTripsUmlautsAndEmoji', () => {
    const s = 'Bankdrücken Größe Übung ß 💪🏽 €\n' + 'x'.repeat(100_000);
    const b = encodeBase64Utf8(s);
    expect(b).toMatch(/^[A-Za-z0-9+/=]+$/);
    expect(decodeBase64Utf8(b)).toBe(s);
    expect(decodeBase64Utf8(wrap(b))).toBe(s);
    // Matches a known value (UTF-8 bytes, not Latin-1).
    expect(encodeBase64Utf8('ä')).toBe('w6Q=');
    expect(decodeBase64Utf8('8J+Sqg==')).toBe('💪');
  });
});

describe('getFile', () => {
  it('getFile_parsesShaAndBase64WithNewlines', async () => {
    const content = '{"name":"Rücken 💪"}\n'.repeat(20);
    const { fn, calls } = fakeFetch([json(200, { sha: 'abc123', encoding: 'base64', size: content.length, content: wrap(encodeBase64Utf8(content)) })]);
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    expect(await gw.getFile()).toEqual({ content, sha: 'abc123' });
    expect(calls).toHaveLength(1);
    expect(calls[0].headers.Accept).toBe('application/vnd.github+json');
  });

  it('getFile_largeFile_fetchesRawBodySecondRequest', async () => {
    const big = '{"x":"Größe"}';
    const { fn, calls } = fakeFetch([
      json(200, { sha: 'bigsha', encoding: 'none', size: 2_000_000, content: '' }),
      new Response(big, { status: 200 }),
    ]);
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    expect(await gw.getFile()).toEqual({ content: big, sha: 'bigsha' });
    expect(calls).toHaveLength(2);
    expect(calls[1].url).toBe(calls[0].url);
    expect(calls[1].headers.Accept).toBe('application/vnd.github.raw+json');
    expect(calls[1].headers.Authorization).toBe(`Bearer ${TOKEN}`);

    // Empty content with size > 0 also triggers the raw request.
    const f2 = fakeFetch([json(200, { sha: 's2', encoding: 'base64', size: 10, content: '' }), new Response('raw', { status: 200 })]);
    expect(await createGitHubGateway(cfg, TOKEN, f2.fn).getFile()).toEqual({ content: 'raw', sha: 's2' });

    // An empty file stays empty without a second request.
    const f3 = fakeFetch([json(200, { sha: 's3', encoding: 'base64', size: 0, content: '' })]);
    expect(await createGitHubGateway(cfg, TOKEN, f3.fn).getFile()).toEqual({ content: '', sha: 's3' });
    expect(f3.calls).toHaveLength(1);
  });

  it('getFile_404_returnsNull', async () => {
    const { fn } = fakeFetch([status(404)]);
    expect(await createGitHubGateway(cfg, TOKEN, fn).getFile()).toBeNull();
  });
});

describe('putFile', () => {
  it('putFile_createsWithoutSha_andUpdatesWithSha', async () => {
    const { fn, calls } = fakeFetch([
      json(201, { content: { sha: 'new1' }, commit: {} }),
      json(200, { content: { sha: 'new2' }, commit: {} }),
    ]);
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    expect(await gw.putFile('Übung 1', null, 'Sync A 2026')).toEqual({ sha: 'new1' });
    expect(await gw.putFile('Übung 2', 'new1', 'Sync A 2027')).toEqual({ sha: 'new2' });

    expect(calls[0].method).toBe('PUT');
    const b0 = JSON.parse(calls[0].body!);
    expect(b0).toEqual({ message: 'Sync A 2026', content: encodeBase64Utf8('Übung 1'), branch: 'main' });
    expect('sha' in b0).toBe(false);
    const b1 = JSON.parse(calls[1].body!);
    expect(b1).toEqual({ message: 'Sync A 2027', content: encodeBase64Utf8('Übung 2'), branch: 'main', sha: 'new1' });
    expect(decodeBase64Utf8(b1.content)).toBe('Übung 2');
    expect(calls[0].headers['Content-Type']).toBe('application/json');
  });
});

describe('errors', () => {
  it('status401_authError', async () => {
    for (const run of [
      (g: ReturnType<typeof createGitHubGateway>) => g.getFile(),
      (g: ReturnType<typeof createGitHubGateway>) => g.putFile('x', null, 'm'),
      (g: ReturnType<typeof createGitHubGateway>) => g.test(),
    ]) {
      const e = await caught(run(createGitHubGateway(cfg, TOKEN, fakeFetch([status(401)]).fn)));
      expect(e).toBeInstanceOf(AuthError);
      expect((e as Error).name).toBe('AuthError');
      expect((e as Error).message).toContain('Token ungültig oder abgelaufen');
    }
  });

  it('status403_authError_differentMessage', async () => {
    const e = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(403)]).fn).getFile());
    expect(e).toBeInstanceOf(AuthError);
    expect((e as Error).message).toContain('Keine Berechtigung oder Limit erreicht');
    expect((e as Error).message).not.toContain('Token ungültig');
    const e2 = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(403)]).fn).putFile('x', 's', 'm'));
    expect(e2).toBeInstanceOf(AuthError);
  });

  it('status404_onPutAndTest_notFoundError', async () => {
    const e1 = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(404)]).fn).putFile('x', null, 'm'));
    expect(e1).toBeInstanceOf(NotFoundError);
    expect((e1 as Error).name).toBe('NotFoundError');
    const e2 = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(404)]).fn).test());
    expect(e2).toBeInstanceOf(NotFoundError);
    expect((e2 as Error).message).toContain('Repository nicht gefunden');
  });

  it('status409And422_conflictError', async () => {
    for (const s of [409, 422]) {
      const e = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(s)]).fn).putFile('x', 'old', 'm'));
      expect(e).toBeInstanceOf(ConflictError);
      expect((e as Error).name).toBe('ConflictError');
    }
  });

  it('otherStatus_genericError', async () => {
    for (const [s, run] of [
      [418, (g: ReturnType<typeof createGitHubGateway>) => g.getFile()],
      [400, (g: ReturnType<typeof createGitHubGateway>) => g.putFile('x', null, 'm')],
      [409, (g: ReturnType<typeof createGitHubGateway>) => g.getFile()],
      [418, (g: ReturnType<typeof createGitHubGateway>) => g.test()],
    ] as const) {
      const e = await caught(run(createGitHubGateway(cfg, TOKEN, fakeFetch([status(s)]).fn)));
      expect(e).toBeInstanceOf(Error);
      for (const C of [AuthError, NotFoundError, ConflictError, NetworkError]) expect(e).not.toBeInstanceOf(C);
      expect((e as Error).message).toBe(`GitHub-Fehler ${s}`);
    }
  });

  it('fetchRejects_networkError', async () => {
    for (const run of [
      (g: ReturnType<typeof createGitHubGateway>) => g.getFile(),
      (g: ReturnType<typeof createGitHubGateway>) => g.putFile('x', null, 'm'),
      (g: ReturnType<typeof createGitHubGateway>) => g.test(),
    ]) {
      const e = await caught(run(createGitHubGateway(cfg, TOKEN, fakeFetch([new TypeError(`Failed to fetch ${TOKEN}`)]).fn)));
      expect(e).toBeInstanceOf(NetworkError);
      expect((e as Error).name).toBe('NetworkError');
      expect(String(e)).not.toContain(TOKEN);
      expect((e as Error).stack ?? '').not.toContain(TOKEN);
      expect((e as Error & { cause?: unknown }).cause).toBeUndefined();
    }
    // A fetch implementation that throws synchronously is mapped as well.
    const sync = (() => { throw new TypeError('bad header'); }) as unknown as typeof fetch;
    expect(await caught(createGitHubGateway(cfg, TOKEN, sync).getFile())).toBeInstanceOf(NetworkError);
  });

  it('tokenOnlyInAuthorizationHeader', async () => {
    const content = 'hallo';
    const { fn, calls } = fakeFetch([
      json(200, { sha: 'a', encoding: 'base64', size: 5, content: encodeBase64Utf8(content) }),
      json(200, { content: { sha: 'b' } }),
      json(200, { permissions: { push: true } }),
      json(200, { name: 'main' }),
      status(401), status(403), status(404), status(409), status(500), new TypeError('offline'),
    ]);
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    await gw.getFile();
    await gw.putFile(content, 'a', 'Sync');
    await gw.test();
    const errors = [
      await caught(gw.getFile()), await caught(gw.putFile('x', 'a', 'm')), await caught(gw.test()),
      await caught(gw.putFile('x', 'a', 'm')), await caught(gw.getFile()), await caught(gw.getFile()),
    ];
    expect(calls.length).toBe(10);
    for (const c of calls) {
      expect(c.url).not.toContain(TOKEN);
      expect(c.body ?? '').not.toContain(TOKEN);
      for (const [k, v] of Object.entries(c.headers)) {
        if (k === 'Authorization') expect(v).toBe(`Bearer ${TOKEN}`);
        else expect(v).not.toContain(TOKEN);
      }
    }
    for (const e of errors) {
      expect(String(e)).not.toContain(TOKEN);
      expect((e as Error).stack ?? '').not.toContain(TOKEN);
      expect(JSON.stringify(e)).not.toContain(TOKEN);
    }
  });
});

describe('test()', () => {
  it('testConnection_checksRepoPushPermissionAndBranch', async () => {
    const ok = fakeFetch([json(200, { full_name: 'matthias/fitness-data', permissions: { push: true } }), json(200, { name: 'main' })]);
    await createGitHubGateway(cfg, TOKEN, ok.fn).test();
    expect(ok.calls.map(c => c.url)).toEqual([
      'https://api.github.com/repos/matthias/fitness-data',
      'https://api.github.com/repos/matthias/fitness-data/branches/main',
    ]);

    // Fine-grained tokens may omit permissions: then only reachability counts.
    const noPerm = fakeFetch([json(200, { full_name: 'x' }), json(200, { name: 'main' })]);
    await createGitHubGateway(cfg, TOKEN, noPerm.fn).test();

    const readOnly = fakeFetch([json(200, { permissions: { push: false, pull: true } })]);
    const e1 = await caught(createGitHubGateway(cfg, TOKEN, readOnly.fn).test());
    expect(e1).toBeInstanceOf(AuthError);
    expect((e1 as Error).message).toContain('Keine Schreibrechte');
    expect(readOnly.calls).toHaveLength(1);

    const noBranch = fakeFetch([json(200, { permissions: { push: true } }), status(404)]);
    const e2 = await caught(createGitHubGateway({ ...cfg, branch: 'daten' }, TOKEN, noBranch.fn).test());
    expect(e2).toBeInstanceOf(NotFoundError);
    expect((e2 as Error).message).toContain('daten');
    expect((e2 as Error).message).not.toContain('Repository nicht gefunden');

    const repo401 = fakeFetch([status(401)]);
    expect(await caught(createGitHubGateway(cfg, TOKEN, repo401.fn).test())).toBeInstanceOf(AuthError);
  });
});

describe('hardening', () => {
  it('noApiVersionHeader', async () => {
    const { fn, calls } = fakeFetch([
      json(200, { sha: 'a', encoding: 'base64', size: 1, content: encodeBase64Utf8('x') }),
      json(200, { content: { sha: 'b' } }),
      json(200, { permissions: { push: true } }), json(200, {}),
    ]);
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    await gw.getFile(); await gw.putFile('x', 'a', 'm'); await gw.test();
    expect(calls).toHaveLength(4);
    for (const c of calls) {
      expect(Object.keys(c.headers).map(k => k.toLowerCase())).not.toContain('x-github-api-version');
      expect(Object.keys(c.headers).sort()).toEqual(
        c.method === 'PUT' ? ['Accept', 'Authorization', 'Content-Type'] : ['Accept', 'Authorization']);
    }
  });

  it('getRequests_useNoStoreCache', async () => {
    const seen: (RequestCache | undefined)[] = [];
    const fn = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      seen.push(init?.cache);
      return json(200, { sha: 'a', encoding: 'base64', size: 1, content: encodeBase64Utf8('x'), permissions: { push: true } });
    }) as typeof fetch;
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    await gw.getFile(); await gw.test();
    expect(seen).toEqual(['no-store', 'no-store', 'no-store']);
  });

  it('invalidUtf8Body_isRejected_responseError', async () => {
    const bad = btoa(String.fromCharCode(0x61, 0xff, 0xfe, 0x62));
    const e = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([json(200, { sha: 'a', encoding: 'base64', size: 4, content: bad })]).fn).getFile());
    expect(e).toBeInstanceOf(ResponseError);
    expect((e as Error).name).toBe('ResponseError');
    expect((e as Error).message).toBe('Antwort von GitHub ist ungültig.');
    expect(() => decodeBase64Utf8(bad)).toThrow();
  });

  it('rawBodyInvalidUtf8_isRejected', async () => {
    const e = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([
      json(200, { sha: 'big', encoding: 'none', size: 2_000_000, content: '' }),
      new Response(new Uint8Array([0x7b, 0xc3, 0x28, 0x7d]), { status: 200 }),
    ]).fn).getFile());
    expect(e).toBeInstanceOf(ResponseError);
    // valid raw UTF-8 still works
    const ok = fakeFetch([
      json(200, { sha: 'big', encoding: 'none', size: 2_000_000, content: '' }),
      new Response(new TextEncoder().encode('Größe 💪'), { status: 200 }),
    ]);
    expect(await createGitHubGateway(cfg, TOKEN, ok.fn).getFile()).toEqual({ content: 'Größe 💪', sha: 'big' });
  });

  it('status429_rateLimitError', async () => {
    for (const run of [
      (g: ReturnType<typeof createGitHubGateway>) => g.getFile(),
      (g: ReturnType<typeof createGitHubGateway>) => g.putFile('x', null, 'm'),
      (g: ReturnType<typeof createGitHubGateway>) => g.test(),
    ]) {
      const e = await caught(run(createGitHubGateway(cfg, TOKEN, fakeFetch([status(429)]).fn)));
      expect(e).toBeInstanceOf(RateLimitError);
      expect((e as Error).name).toBe('RateLimitError');
      expect((e as Error).message).toBe('GitHub-Limit erreicht. Bitte später erneut versuchen.');
    }
  });

  it('testConnection_notFoundMessage', async () => {
    const e = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(404)]).fn).test());
    expect(e).toBeInstanceOf(NotFoundError);
    expect((e as Error).message).toBe('Repository nicht gefunden oder Token hat keinen Zugriff');
    const c = await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([status(422)]).fn).putFile('x', 's', 'm'));
    expect((c as Error).message).toBe(
      'Die Datei wurde zwischenzeitlich geändert oder GitHub hat die Änderung abgelehnt (z. B. geschützter Branch). Bitte erneut synchronisieren.');
  });

  it('gatewayRejectsInvalidConfig_configError_notNetworkError', async () => {
    const fn = fakeFetch([]).fn;
    const bad: [SyncConfig, string][] = [
      [{ ...cfg, repo: 'a/b/c' }, TOKEN], [{ ...cfg, repo: '../x' }, TOKEN], [{ ...cfg, path: '/abs.json' }, TOKEN],
      [{ ...cfg, path: 'a/../b' }, TOKEN], [{ ...cfg, branch: 'a b' }, TOKEN], [cfg, ''], [cfg, 'tok\nen'],
    ];
    for (const [c, t] of bad) {
      const e = await caught((async () => createGitHubGateway(c, t, fn))());
      expect(e).toBeInstanceOf(ConfigError);
      expect(e).not.toBeInstanceOf(NetworkError);
      expect((e as Error).name).toBe('ConfigError');
    }
  });

  it('tokenWithNewlineOrSpaceOrUmlaut_isRejected', async () => {
    for (const t of ['ghp_a\nb', 'ghp_a b', 'ghp_äb', ' ghp_ab', 'ghp_ab\n', 'ghp_\tab']) {
      const e = await caught((async () => createGitHubGateway(cfg, t, fakeFetch([]).fn))());
      expect(e).toBeInstanceOf(ConfigError);
      expect(String((e as Error).message)).not.toContain(t.trim());
    }
  });
});

describe('hardening 2', () => {
  afterEach(() => { vi.useRealTimers(); });
  const hang = (honourAbort = true) => ((_u: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_res, rej) => {
    if (honourAbort) init?.signal?.addEventListener('abort', () => rej(new DOMException('aborted', 'AbortError')));
  })) as typeof fetch;
  const hangingBody = () => {
    const calls: number[] = [];
    const fn = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      calls.push(1);
      return {
        ok: true, status: 200,
        json: () => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))),
        arrayBuffer: () => new Promise(() => {}),
      } as unknown as Response;
    }) as typeof fetch;
    return fn;
  };

  it('request_hangingFetch_timesOut_syncTimeoutError', async () => {
    vi.useFakeTimers();
    for (const honour of [true, false]) {
      const p = caught(createGitHubGateway(cfg, TOKEN, hang(honour)).getFile());
      await vi.advanceTimersByTimeAsync(30_000);
      const e = await p;
      expect(e).toBeInstanceOf(SyncTimeoutError);
      expect(e).toBeInstanceOf(NetworkError);
      expect((e as Error).message).toBe('Zeitüberschreitung bei GitHub. Bitte erneut versuchen.');
    }
  });

  it('request_hangingBodyRead_timesOut', async () => {
    vi.useFakeTimers();
    const p = caught(createGitHubGateway(cfg, TOKEN, hangingBody()).getFile());
    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false; void p.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBeInstanceOf(SyncTimeoutError);
    const p2 = caught(createGitHubGateway(cfg, TOKEN, hangingBody()).test());
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await p2).toBeInstanceOf(SyncTimeoutError);
  });

  it('timeout_clearedAfterSuccess_noTimerLeak', async () => {
    vi.useFakeTimers();
    const ok = fakeFetch([
      json(200, { sha: 'a', encoding: 'base64', size: 1, content: encodeBase64Utf8('x') }),
      json(200, { content: { sha: 'b' } }), json(200, { permissions: { push: true } }), json(200, {}),
      json(200, { sha: 'big', encoding: 'none', size: 9, content: '' }), new Response('raw', { status: 200 }),
    ]);
    const gw = createGitHubGateway(cfg, TOKEN, ok.fn);
    await gw.getFile(); await gw.putFile('x', 'a', 'm'); await gw.test(); await gw.getFile();
    expect(vi.getTimerCount()).toBe(0);
    for (const r of [status(401), status(500), new TypeError('x')]) {
      await caught(createGitHubGateway(cfg, TOKEN, fakeFetch([r]).fn).getFile().catch((e) => { throw e; }));
      expect(vi.getTimerCount()).toBe(0);
    }
    const p = caught(createGitHubGateway(cfg, TOKEN, hang()).getFile());
    await vi.advanceTimersByTimeAsync(30_000);
    await p;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('timeout_isInjectable', async () => {
    vi.useFakeTimers();
    const p = caught(createGitHubGateway(cfg, TOKEN, hang(), { timeoutMs: 50 }).putFile('x', null, 'm'));
    await vi.advanceTimersByTimeAsync(49);
    let settled = false; void p.then(() => { settled = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await p).toBeInstanceOf(SyncTimeoutError);
  });

  it('requestsOmitCredentialsAndReferrer', async () => {
    const inits: RequestInit[] = [];
    const fn = (async (_u: RequestInfo | URL, init?: RequestInit) => {
      inits.push(init!);
      return json(200, { sha: 'a', encoding: 'base64', size: 1, content: encodeBase64Utf8('x'), permissions: { push: true }, content2: 1 });
    }) as typeof fetch;
    const gw = createGitHubGateway(cfg, TOKEN, fn);
    await gw.getFile(); await gw.test();
    await caught(gw.putFile('x', 'a', 'm'));
    expect(inits).toHaveLength(4);
    for (const i of inits) {
      expect(i.credentials).toBe('omit');
      expect(i.referrerPolicy).toBe('no-referrer');
      expect(i.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it('gatewayUsesTrimmedConfig', async () => {
    const { fn, calls } = fakeFetch([status(404), json(200, {}), json(200, {})]);
    const gw = createGitHubGateway({ repo: ' a/b ', path: ' f.json ', branch: ' main ' }, TOKEN, fn);
    await gw.getFile(); await gw.test();
    expect(calls[0].url).toBe('https://api.github.com/repos/a/b/contents/f.json?ref=main');
    expect(calls[1].url).toBe('https://api.github.com/repos/a/b');
    expect(calls[2].url).toBe('https://api.github.com/repos/a/b/branches/main');
  });

  it('status5xx_serverError', async () => {
    for (const s of [500, 502, 503]) {
      for (const run of [
        (g: ReturnType<typeof createGitHubGateway>) => g.getFile(),
        (g: ReturnType<typeof createGitHubGateway>) => g.putFile('x', null, 'm'),
        (g: ReturnType<typeof createGitHubGateway>) => g.test(),
      ]) {
        const e = await caught(run(createGitHubGateway(cfg, TOKEN, fakeFetch([status(s)]).fn)));
        expect(e).toBeInstanceOf(ServerError);
        expect((e as Error).message).toBe(`GitHub ist gerade nicht erreichbar (Fehler ${s}). Bitte später erneut versuchen.`);
      }
    }
  });
});

describe('url and headers', () => {
  it('urlAndHeaders_areExact', async () => {
    const c: SyncConfig = { repo: 'mat-thias/fit.ness', path: 'daten/fitness data?.json', branch: 'feature/sync#1' };
    const { fn, calls } = fakeFetch([
      status(404),
      json(201, { content: { sha: 'x' } }),
      json(200, { permissions: { push: true } }),
      json(200, {}),
    ]);
    const gw = createGitHubGateway(c, TOKEN, fn);
    await gw.getFile();
    await gw.putFile('a', null, 'm');
    await gw.test();
    expect(calls[0].url).toBe(
      'https://api.github.com/repos/mat-thias/fit.ness/contents/daten/fitness%20data%3F.json?ref=feature%2Fsync%231',
    );
    expect(calls[0].method).toBe('GET');
    expect(calls[1].url).toBe('https://api.github.com/repos/mat-thias/fit.ness/contents/daten/fitness%20data%3F.json');
    expect(JSON.parse(calls[1].body!).branch).toBe('feature/sync#1');
    expect(calls[2].url).toBe('https://api.github.com/repos/mat-thias/fit.ness');
    expect(calls[3].url).toBe('https://api.github.com/repos/mat-thias/fit.ness/branches/feature%2Fsync%231');
    for (const call of calls) {
      expect(call.headers.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(call.headers).not.toHaveProperty('X-GitHub-Api-Version');
      expect(call.headers.Accept).toBe('application/vnd.github+json');
    }
    // Leading/trailing slashes in path are not doubled.
    const f2 = fakeFetch([status(404)]);
    await createGitHubGateway({ ...cfg, path: 'a/b.json' }, TOKEN, f2.fn).getFile();
    expect(f2.calls[0].url).toBe('https://api.github.com/repos/matthias/fitness-data/contents/a/b.json?ref=main');
  });
});
