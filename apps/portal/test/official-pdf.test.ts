// @vitest-environment jsdom
// The official PDF of an advertisement in the portal (R1-131): the link on the public page, and the
// route that sends the browser to the signed link of the store.
import { type Lang, t } from '@prb/ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as bnRoute from '../app/bn/drives/[code]/official-pdf/route.js';
import * as enRoute from '../app/drives/[code]/official-pdf/route.js';
import { AdvertScreen } from '../components/advert/AdvertScreen.js';
import { adAt, adFacts, advertisementsAt } from './advertisement-fixtures.js';

const C1 = '2024-04-06T06:30:00.000Z';
const PDF = { sizeBytes: 1_258_291, publishedAt: '2024-03-08T06:30:00.000Z' };
const CODE = 'wbp_si_2024';
const LINK = 'https://files.example.test/b/files/x?X-Amz-Signature=1';

function show(lang: Lang, officialPdf: typeof PDF | null, pdfFailed = false): HTMLElement {
  const root = document.createElement('div');
  const advertisement = adAt({ ...adFacts(CODE), officialPdf }, C1);
  root.innerHTML = renderToStaticMarkup(
    createElement(AdvertScreen, {
      lang,
      signedIn: false,
      advertisement,
      now: new Date(C1),
      pdfFailed,
    }),
  );
  return root;
}

describe('R1-131 the link on the advertisement page', () => {
  it('TC-R1-131-25 the link has the type, the size and the date; no PDF: no card', () => {
    for (const [lang, base] of [
      ['en', ''],
      ['bn', '/bn'],
    ] as const) {
      const root = show(lang, PDF);
      const card = root.querySelector('section[aria-labelledby="ad-pdf"]');
      expect(card?.querySelector('h2')?.textContent).toBe(t(lang, 'advert.pdf'));
      const links = Array.from(card?.querySelectorAll('a') ?? []);
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        `${base}/drives/${CODE}/official-pdf`,
      ]);
      expect(links[0]?.textContent).toContain(t(lang, 'upload.chip.pdf'));
      expect(links[0]?.textContent).toMatch(lang === 'en' ? /1\.2 MB/ : /১\.২/);
      expect(card?.textContent).toMatch(lang === 'en' ? /Published on 0?8 March 2024/ : /২০২৪/);
      expect(show(lang, null).querySelector('#ad-pdf')).toBeNull();
    }
  });

  it('TC-R1-131-27 the message after a failed link', () => {
    for (const lang of ['en', 'bn'] as const) {
      expect(show(lang, PDF, true).textContent).toContain(t(lang, 'advert.pdfFailed'));
      expect(show(lang, PDF).textContent).not.toContain(t(lang, 'advert.pdfFailed'));
      expect(show(lang, null, true).textContent).toContain(t(lang, 'advert.pdfFailed'));
    }
  });
});

describe('R1-131 the route of the PDF', () => {
  const fetchMock = vi.fn<typeof fetch>();
  let lines: string[];
  let open: (code: string, lang?: Lang) => Promise<Response>;
  /** The answer of the PDF route of the API. */
  let link: () => Response;

  /** A link that the API made now, with a life of these seconds. */
  const linkFor = (seconds: number): Response =>
    json(200, { url: LINK, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() });
  const json = (status: number, body: unknown): Response =>
    new Response(JSON.stringify(body), { status });
  const linkCalls = (): string[] =>
    fetchMock.mock.calls.map(([url]) => url as string).filter((url) => url.includes('pdf'));

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.stubEnv('CANDIDATE_API_URL', 'http://127.0.0.1:3104');
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', 'https://files.example.test');
    vi.stubGlobal('fetch', fetchMock);
    lines = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      lines.push(String(chunk));
      return true;
    });
    const answer = advertisementsAt(C1);
    const advertisements = answer.advertisements.map((ad) =>
      ad.driveCode === CODE ? { ...ad, officialPdf: PDF } : ad,
    );
    link = () => linkFor(60);
    fetchMock.mockImplementation((url) =>
      Promise.resolve(
        (url as string).includes('pdf') ? link() : json(200, { ...answer, advertisements }),
      ),
    );
    vi.resetModules();
    const route = await import('../lib/official-pdf.server.js');
    open = (code, lang = 'en') => route.officialPdfResponse(Promise.resolve({ code }), lang);
  });

  afterEach(() => {
    fetchMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('TC-R1-131-26 303 to the signed link; requests in a short time share 1 link', async () => {
    const both = await Promise.all([open(CODE), open(CODE, 'bn')]);
    for (const res of [...both, await open(CODE)]) {
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(LINK);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(res.headers.get('referrer-policy')).toBe('no-referrer');
    }
    expect(linkCalls()).toEqual([
      `http://127.0.0.1:3104/candidate/v1/public/advertisements/${CODE}/official-pdf`,
    ]);
    await vi.advanceTimersByTimeAsync(20_000);
    await open(CODE);
    expect(linkCalls()).toHaveLength(2);
  });

  it('TC-R1-131-26 a link with a short life is shared for 1 third of its life only', async () => {
    link = () => linkFor(9);
    await open(CODE);
    await vi.advanceTimersByTimeAsync(2_900);
    await open(CODE);
    expect(linkCalls()).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    await open(CODE);
    expect(linkCalls()).toHaveLength(2);
  });

  it('TC-R1-131-27 a link that is not of the file store: 303 back to the page', async () => {
    const { expiresAt } = (await linkFor(60).json()) as { expiresAt: string };
    for (const url of ['https://evil.test/x', 'http://files.example.test/x']) {
      link = () => json(200, { url, expiresAt });
      expect((await open(CODE)).headers.get('location')).toBe(`/drives/${CODE}?pdf=unavailable`);
    }
    vi.stubEnv('FILES_S3_PUBLIC_ENDPOINT', '');
    link = () => linkFor(60);
    expect((await open(CODE)).headers.get('location')).toBe(`/drives/${CODE}?pdf=unavailable`);
  });

  it('TC-R1-131-27 another method: 405 and no link', () => {
    for (const route of [enRoute, bnRoute]) {
      const res = route.HEAD();
      expect(res.status).toBe(405);
      expect(res.headers.get('allow')).toBe('GET');
    }
    expect(linkCalls()).toEqual([]);
  });

  it('TC-R1-131-27 no PDF, an unknown code or an error: 303 back to the page', async () => {
    for (const code of ['kp_si_2023', 'none', '__proto__', '../../x', '//evil.test']) {
      const res = await open(code, 'bn');
      expect(res.status).toBe(303);
      expect(res.headers.get('location')).toBe(
        `/bn/drives/${encodeURIComponent(code)}?pdf=unavailable`,
      );
    }
    expect(linkCalls()).toEqual([]);
    for (const bad of [
      () => json(503, { error: 'storage_unavailable' }),
      () => json(200, { url: 'javascript:alert(1)', expiresAt: C1 }),
      () => json(200, {}),
      () => json(200, { url: LINK, expiresAt: 'soon' }),
    ]) {
      link = bad;
      const res = await open(CODE);
      expect(res.headers.get('location')).toBe(`/drives/${CODE}?pdf=unavailable`);
    }
    // A failed link is not kept.
    link = () => linkFor(60);
    expect((await open(CODE)).headers.get('location')).toBe(LINK);
    expect(lines.filter((line) => line.includes('official_pdf_failed'))).toHaveLength(4);
    expect(lines.join('')).not.toContain('X-Amz');
  });
});
