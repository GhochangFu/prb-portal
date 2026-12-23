// The portal read of the public list of the drives (R1-97 D-7): the time limit, the copy in the
// memory of the process and the shared request. `fetch` and the timers are false. Each test gets a
// new module, so no copy of another test stays.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PublicDrivesView } from '../lib/public-drives.server.js';
import { publicDrivesCopySeconds } from '../lib/portal-env.js';
import { C1, END, publicAnswerAt } from './public-drives-fixtures.js';

const URL_OF_ROUTE = 'http://127.0.0.1:3104/candidate/v1/public/drives';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

/** As the real `fetch`: it gives no answer, and it rejects when the signal of the caller stops it. */
function neverAnswers(_url: unknown, init?: RequestInit): Promise<Response> {
  return new Promise((_resolve, reject) => {
    init?.signal?.addEventListener('abort', () => {
      reject(init.signal?.reason as Error);
    });
  });
}

function codesOf(view: PublicDrivesView): string[] {
  return view.status === 'ok' ? view.drives.map((drive) => drive.driveCode) : [];
}

describe('the portal read of the public list of the drives', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let lines: string[];
  let load: () => Promise<PublicDrivesView>;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', undefined);
    vi.stubGlobal('fetch', fetchMock);
    lines = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    vi.resetModules();
    ({ loadPublicDrives: load } = await import('../lib/public-drives.server.js'));
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('TC-R1-97-39 (loader) a failed drive request gives "unavailable" in 2 s or less', async () => {
    const failures: [string, typeof fetch, string][] = [
      ['never answers', neverAnswers, 'candidate_api_timeout'],
      ['500', () => Promise.resolve(answer(500, { error: 'x' })), 'candidate_api_500'],
      ['429', () => Promise.resolve(answer(429, { error: 'x' })), 'candidate_api_429'],
      [
        'another form',
        () => Promise.resolve(answer(200, { drives: [] })),
        'candidate_api_bad_answer',
      ],
      [
        'no JSON',
        () => Promise.resolve(new Response('<b>secret</b>', { status: 200 })),
        'candidate_api_bad_answer',
      ],
      [
        'network error',
        () => Promise.reject(new TypeError('fetch failed')),
        'candidate_api_network',
      ],
    ];
    for (const [name, failure, code] of failures) {
      lines = [];
      fetchMock.mockReset();
      fetchMock.mockImplementation(failure);
      const settled = vi.fn<(view: PublicDrivesView) => void>();
      void load().then(settled);
      await vi.advanceTimersByTimeAsync(2000);
      expect(settled, name).toHaveBeenCalledExactlyOnceWith({ status: 'unavailable' });
      expect(lines, name).toHaveLength(1);
      expect(JSON.parse(lines[0] ?? ''), name).toStrictEqual({
        time: expect.any(String) as string,
        event: 'public_drives_failed',
        code,
      });
    }
    // The time limit also covers a body that does not end.
    fetchMock.mockImplementation((_url, init) =>
      Promise.resolve(
        new Response(
          new ReadableStream({
            start(controller) {
              init?.signal?.addEventListener('abort', () => {
                controller.error(init.signal?.reason);
              });
            },
          }),
          { status: 200 },
        ),
      ),
    );
    const settled = vi.fn<(view: PublicDrivesView) => void>();
    void load().then(settled);
    await vi.advanceTimersByTimeAsync(1999);
    expect(settled).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toHaveBeenCalledExactlyOnceWith({ status: 'unavailable' });
  });

  it('TC-R1-97-39 (loader) a bad setting gives "unavailable" and its name in the log, not its value', async () => {
    vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', 'bad-value');
    expect(await load()).toStrictEqual({ status: 'unavailable' });
    vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', undefined);
    vi.stubEnv('CANDIDATE_API_URL', 'bad-value');
    expect(await load()).toStrictEqual({ status: 'unavailable' });
    expect(lines.map((line) => (JSON.parse(line) as { code: string }).code)).toStrictEqual([
      'setting_PUBLIC_DRIVES_COPY_SECONDS',
      'setting_CANDIDATE_API_URL',
    ]);
    expect(lines.join('')).not.toContain('bad-value');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('TC-R1-97-40 (loader) the copy serves the page when the route gives 429', async () => {
    fetchMock.mockResolvedValueOnce(answer(200, publicAnswerAt(C1)));
    fetchMock.mockImplementation(() => Promise.resolve(answer(429, { error: 'x' })));
    const first = await load();
    expect(first).toMatchObject({ status: 'ok', nowMs: Date.parse(C1) });
    expect(codesOf(first)).toStrictEqual(['wbp_si_2024']);

    // Younger than 5 s: the copy comes first, with no request.
    await vi.advanceTimersByTimeAsync(4999);
    expect(await load()).toMatchObject({ status: 'ok', nowMs: Date.parse(C1) + 4999 });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(115_001);
    const old = await load();
    expect(old).toMatchObject({ status: 'ok', nowMs: Date.parse(C1) + 120_000 });
    expect(codesOf(old)).toStrictEqual(['wbp_si_2024']);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    await vi.advanceTimersByTimeAsync(1);
    expect(await load()).toStrictEqual({ status: 'unavailable' });
  });

  it('TC-R1-97-93 the copy never says open for a closed drive', async () => {
    const before = new Date(Date.parse(END) - 30_000).toISOString();
    for (const seconds of ['60', '0']) {
      vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', seconds);
      fetchMock.mockReset();
      fetchMock.mockResolvedValueOnce(answer(200, publicAnswerAt(before)));
      fetchMock.mockRejectedValue(new TypeError('fetch failed'));
      // The copy of the first turn is too old for the second turn.
      await vi.advanceTimersByTimeAsync(121_000);
      const open = await load();
      expect(codesOf(open), seconds).toContain('kp_cons_2024');
      expect(JSON.stringify(open), seconds).toContain('near-kp_cons_2024');

      await vi.advanceTimersByTimeAsync(31_000);
      const later = await load();
      expect(later.status, seconds).toBe('ok');
      expect(codesOf(later), seconds).toContain('wbp_cons_2024');
      expect(JSON.stringify(later), seconds).not.toContain('kp_cons_2024');
      expect(fetchMock).toHaveBeenCalledTimes(seconds === '60' ? 1 : 2);
    }

    // The request has no value of a visitor.
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe(URL_OF_ROUTE);
    const headers = new Headers(init?.headers);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('x-forwarded-for')).toBe(false);
    expect(init?.cache).toBe('no-store');
  });

  it('TC-R1-97-97 parallel visitors share 1 request', async () => {
    const slow = (): Promise<Response> =>
      new Promise((resolve) => {
        setTimeout(() => {
          resolve(answer(200, publicAnswerAt(C1)));
        }, 100);
      });
    const visitors = async (): Promise<PublicDrivesView[]> => {
      const views = Promise.all(Array.from({ length: 200 }, () => load()));
      await vi.advanceTimersByTimeAsync(2000);
      return views;
    };

    // A failed shared request with no copy: all give `unavailable`, and the next load tries again.
    fetchMock.mockImplementationOnce(neverAnswers);
    const failed = await visitors();
    expect(failed.every((view) => view.status === 'unavailable')).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(lines).toHaveLength(1);

    // No copy, then a copy that is older than 5 s, then the setting 0.
    fetchMock.mockImplementation(slow);
    for (const [calls, seconds] of [
      [2, undefined],
      [3, undefined],
      [4, '0'],
    ] as const) {
      vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', seconds);
      const views = await visitors();
      expect(views.every((view) => view.status === 'ok')).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(calls);
      await vi.advanceTimersByTimeAsync(5000);
    }
  });

  it('R1-97 setting: publicDrivesCopySeconds reads PUBLIC_DRIVES_COPY_SECONDS', () => {
    expect(publicDrivesCopySeconds()).toBe(5);
    for (const [value, seconds] of [
      ['0', 0],
      ['60', 60],
    ] as const) {
      vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', value);
      expect(publicDrivesCopySeconds()).toBe(seconds);
    }
    for (const value of ['61', '-1', '1.5', 'abc', '']) {
      vi.stubEnv('PUBLIC_DRIVES_COPY_SECONDS', value);
      expect(() => publicDrivesCopySeconds(), value).toThrow(
        'PUBLIC_DRIVES_COPY_SECONDS must be a whole number from 0 to 60',
      );
    }
  });
});
