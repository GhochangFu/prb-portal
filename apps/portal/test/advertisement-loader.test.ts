// The portal read of the public advertisements (R1-103): 1 advertisement from the copy in the memory
// of the process. `fetch` and the timers are false. Each test gets a new module.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdvertisementView } from '../lib/public-drives.server.js';
import { advertisementsAt } from './advertisement-fixtures.js';
import { publicAnswerAt } from './public-drives-fixtures.js';

/** 1 s before the last second of kp_cons_2024 ends. */
const BEFORE_END = '2024-03-29T18:29:59.000Z';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe('the portal read of 1 advertisement', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let lines: string[];
  let load: (code: string) => Promise<AdvertisementView>;
  let loadList: () => Promise<{ status: string }>;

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
    ({ loadAdvertisement: load, loadPublicDrives: loadList } =
      await import('../lib/public-drives.server.js'));
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('TC-R1-103-19 a known code, an unknown code and an error', async () => {
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, advertisementsAt(BEFORE_END))));
    const first = await load('kp_cons_2024');
    expect(first).toMatchObject({ status: 'ok', nowMs: Date.parse(BEFORE_END) });
    expect(first.status === 'ok' && first.advertisement.window).toBe('open');
    // A closed drive has its page.
    const closed = await load('kp_si_2023');
    expect(closed.status === 'ok' && closed.advertisement.window).toBe('closed');
    for (const code of [
      'none',
      '__proto__',
      'constructor',
      '',
      'KP_SI_2023',
      '../drives',
      'a%2fb',
    ]) {
      expect(await load(code), code).toEqual({ status: 'not_found' });
    }
    // The state comes from the time now and not from the time of the copy.
    await vi.advanceTimersByTimeAsync(1000);
    const later = await load('kp_cons_2024');
    expect(later.status === 'ok' && later.advertisement.window).toBe('closed');
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(200_000);
    fetchMock.mockImplementation(() => Promise.resolve(answer(500, { error: 'x' })));
    expect(await load('kp_cons_2024')).toEqual({ status: 'unavailable' });
    // With no answer, the page does not say that the advertisement does not exist.
    expect(await load('none')).toEqual({ status: 'unavailable' });
    expect(JSON.parse(lines[0] ?? '')).toStrictEqual({
      time: expect.any(String) as string,
      event: 'public_advertisements_failed',
      code: 'candidate_api_500',
    });
    fetchMock.mockImplementation(() => Promise.resolve(answer(200, { now: BEFORE_END })));
    expect(await load('kp_cons_2024')).toEqual({ status: 'unavailable' });
    expect(lines.at(-1)).toContain('candidate_api_bad_answer');
  });

  it('TC-R1-103-20 1 request with no cookie, and the copy after an error', async () => {
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        answer(
          200,
          (url as string).endsWith('/advertisements')
            ? advertisementsAt(BEFORE_END)
            : publicAnswerAt(BEFORE_END),
        ),
      ),
    );
    await Promise.all([load('kp_cons_2024'), load('wbp_si_2024'), load('none')]);
    await vi.advanceTimersByTimeAsync(4000);
    await load('kp_cons_2024');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('http://127.0.0.1:3104/candidate/v1/public/advertisements');
    expect(init?.headers).toBeUndefined();
    expect(init?.cache).toBe('no-store');

    // The home page has its own copy.
    expect((await loadList()).status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockImplementation(() => Promise.resolve(answer(429, { error: 'x' })));
    await vi.advanceTimersByTimeAsync(100_000);
    expect((await load('wbp_si_2024')).status).toBe('ok');
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await load('wbp_si_2024')).status).toBe('unavailable');
  });
});
