// @vitest-environment jsdom
// The public page "How to apply" of a drive (R1-144) as the server renders it, and the links to it.
import { type Lang, t } from '@prb/ui';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { adAt, testAd } from './advertisement-fixtures.js';
import { driveItem } from './apply-fixtures.js';
import { GUIDE_CODE, guideJson } from './guide-fixtures.js';
import { C1 } from './public-drives-fixtures.js';

vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: () => undefined }) }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({}),
  notFound: () => {
    throw new Error('NOT_FOUND');
  },
}));
vi.mock('../lib/public-drives.server.js', () => ({ loadAdvertisement: vi.fn() }));
vi.mock('../lib/guides.server.js', () => ({ loadGuide: vi.fn() }));

const { guideMetadata, guidePage } = await import('../components/guide/page.js');
const { advertPage } = await import('../components/advert/page.js');
const loadAdvertisement = vi.mocked(
  (await import('../lib/public-drives.server.js')).loadAdvertisement,
);
const loadGuide = vi.mocked((await import('../lib/guides.server.js')).loadGuide);

const NAMES = { en: 'Test drive', bn: 'পরীক্ষা' };
const props = (code = GUIDE_CODE) => ({ params: Promise.resolve({ code }) });

function published(configVersion: number | null): void {
  loadAdvertisement.mockResolvedValue({
    status: 'ok',
    advertisement: adAt(testAd({ driveCode: GUIDE_CODE, names: NAMES, configVersion }), C1),
    nowMs: Date.parse(C1),
  });
}

async function show(lang: Lang): Promise<HTMLElement> {
  const root = document.createElement('div');
  root.innerHTML = renderToStaticMarkup(await guidePage(props(), lang));
  return root;
}

const all = (root: Element, selector: string): Element[] => [...root.querySelectorAll(selector)];
const textOf = (element: Element | null | undefined): string =>
  (element?.textContent ?? '').replaceAll('\u00a0', ' ');

beforeEach(() => {
  published(1);
  loadGuide.mockResolvedValue(guideJson());
});

describe('the page of a guide', () => {
  it('TC-R1-144-09 each step, picture, mark and text is in the HTML of the server', async () => {
    const root = await show('en');
    const guide = guideJson();
    expect(textOf(root.querySelector('h1'))).toBe('How to apply: Test drive');
    expect(all(root, '.rb-guide-toc a').map((a) => a.getAttribute('href'))).toEqual(
      guide.steps.map(({ id }) => `#step-${id}`),
    );
    const sections = all(root, '.rb-guide-step');
    expect(sections).toHaveLength(guide.steps.length);
    guide.steps.forEach((step, index) => {
      const section = sections[index];
      if (section === undefined) throw new Error('no section');
      expect(section.id).toBe(`step-${step.id}`);
      expect(textOf(section.querySelector('h2'))).toBe(
        `Step ${String(index + 1)} of ${String(guide.steps.length)}: ${step.title.en}`,
      );
      expect(textOf(section)).toContain(step.lead.en);
      const pictures = all(section, 'img');
      expect(pictures.map((img) => img.getAttribute('src'))).toEqual(
        [step.shots.desktop, step.shots.phone].map(
          (shot) => `/drives/${GUIDE_CODE}/how-to-apply/${shot?.file ?? ''}`,
        ),
      );
      for (const img of pictures) {
        expect(img.getAttribute('alt')).toBe(`Picture of this screen: ${step.title.en}`);
        expect(img.getAttribute('loading')).toBe('lazy');
        expect(Number(img.getAttribute('width'))).toBeGreaterThan(0);
        expect(Number(img.getAttribute('height'))).toBeGreaterThan(0);
      }
      const [desktop, phone] = all(section, 'svg.rb-guide-marks');
      for (const [svg, set] of [
        [desktop, 'desktop'],
        [phone, 'phone'],
      ] as const) {
        const shot = step.shots[set];
        expect(svg?.getAttribute('viewBox')).toBe(
          `0 0 ${String(shot?.width)} ${String(shot?.height)}`,
        );
        expect(svg?.getAttribute('aria-hidden')).toBe('true');
        const marks = all(svg as Element, 'rect').map((rect) =>
          ['x', 'y', 'width', 'height'].map((name) => Number(rect.getAttribute(name))),
        );
        expect(marks).toEqual(
          step.fields.map(({ boxes }) => {
            const box = boxes[set];
            return [box?.x, box?.y, box?.w, box?.h];
          }),
        );
      }
      const items = all(section, '.rb-guide-fields > li');
      expect(items).toHaveLength(step.fields.length);
      step.fields.forEach((field, n) => {
        for (const text of [field.label, field.action, field.help, field.note]) {
          expect(textOf(items[n])).toContain(text?.en ?? '');
        }
      });
    });
    expect(textOf(root)).toContain(t('en', 'guide.invented'));
  });

  it('TC-R1-144-09 no style, no script, no button and no marked field before the script runs', async () => {
    for (const lang of ['en', 'bn'] as const) {
      const root = await show(lang);
      expect(all(root, '[style], style, script, button, [aria-current="step"]')).toEqual([]);
      expect(all(root, '.rb-guide-pointer')).toEqual([]);
    }
  });

  it('TC-R1-144-09 a guide with no phone pictures shows the desktop pictures at each width', async () => {
    const guide = guideJson();
    for (const step of guide.steps) {
      delete step.shots.phone;
      for (const field of step.fields) delete field.boxes.phone;
    }
    loadGuide.mockResolvedValue(guide);
    const root = await show('en');
    expect(all(root, 'img')).toHaveLength(guide.steps.length);
    expect(all(root, '.rb-guide-desktop, .rb-guide-phone')).toEqual([]);
  });

  it('TC-R1-144-08 the note when the published version is another one', async () => {
    const note = t('en', 'guide.old');
    for (const [version, shown] of [
      [1, false],
      [null, false],
      [2, true],
    ] as const) {
      published(version);
      const root = await show('en');
      expect(textOf(root).includes(note), String(version)).toBe(shown);
    }
    published(2);
    const root = await show('en');
    const link = all(root, '.rb-notice a').map((a) => a.getAttribute('href'));
    expect(link).toEqual([`/drives/${GUIDE_CODE}`]);
    expect(textOf(await show('bn'))).toContain(t('bn', 'guide.old'));
  });

  it('TC-R1-144-11 the Bengali page: the note, and the English guide with its language', async () => {
    const root = await show('bn');
    expect(textOf(root.querySelector('h1'))).toBe(t('bn', 'guide.for', { name: NAMES.bn }));
    expect(textOf(root)).toContain(t('bn', 'text.onlyEnglish'));
    const [first, second] = all(root, '.rb-guide-step');
    // A text with a Bengali value has it; each other text is English and says so.
    expect(textOf(first?.querySelector('h2'))).toContain('আপনার অ্যাকাউন্ট তৈরি করুন');
    const english = (section: Element | undefined): string[] =>
      all(section as Element, '[lang="en"]').map(textOf);
    expect(english(first)).toContain('Write your name and your date of birth.');
    expect(english(second)).toContain('Your personal details');
    // No English text without its language.
    for (const element of all(root, '[lang="en"]')) element.remove();
    for (const img of all(root, 'img')) img.remove();
    expect(textOf(root)).not.toMatch(/[A-Za-z]/);
    expect(textOf(await show('en'))).not.toContain(t('en', 'text.onlyEnglish'));
  });

  it('TC-R1-144-04 no guide, or a drive that is not published: the 404 page', async () => {
    loadGuide.mockResolvedValue(null);
    await expect(guidePage(props(), 'en')).rejects.toThrow('NOT_FOUND');
    expect(await guideMetadata(props(), 'en')).toEqual({});
    loadGuide.mockClear();
    loadGuide.mockResolvedValue(guideJson());
    loadAdvertisement.mockResolvedValue({ status: 'not_found' });
    await expect(guidePage(props(), 'en')).rejects.toThrow('NOT_FOUND');
    // The folder of an unknown drive is not read.
    expect(loadGuide).not.toHaveBeenCalled();
  });

  it('TC-R1-144-04 no answer of the public list: the page says so', async () => {
    loadAdvertisement.mockResolvedValue({ status: 'unavailable' });
    const root = await show('en');
    expect(textOf(root)).toContain(t('en', 'advert.unavailable'));
    expect(loadGuide).not.toHaveBeenCalled();
  });

  it('TC-R1-144-09 the title of the page', async () => {
    expect((await guideMetadata(props(), 'en')).title).toMatch(/^How to apply – Test drive/);
  });
});

describe('the links to the guide', () => {
  it('TC-R1-144-10 the advertisement has the link only when the drive has a guide', async () => {
    for (const lang of ['en', 'bn'] as const) {
      const href = `${lang === 'bn' ? '/bn' : ''}/drives/${GUIDE_CODE}/how-to-apply`;
      for (const [guide, count] of [
        [guideJson(), 1],
        [null, 0],
      ] as const) {
        loadGuide.mockResolvedValue(guide);
        const root = document.createElement('div');
        root.innerHTML = renderToStaticMarkup(await advertPage(props(), lang));
        const links = all(root, `a[href="${href}"]`);
        expect(links.map(textOf)).toEqual(Array(count).fill(t(lang, 'guide.link')));
      }
    }
  });

  it('TC-R1-144-10 the start of the application form has the link only with a guide', async () => {
    const { StartPanel } = await import('../components/apply/StartPanel.js');
    for (const hasGuide of [true, false]) {
      const root = document.createElement('div');
      root.innerHTML = renderToStaticMarkup(
        createElement(StartPanel, { lang: 'en', item: driveItem(), hasGuide }),
      );
      const links = all(root, 'a').filter((a) => a.getAttribute('href')?.endsWith('/how-to-apply'));
      expect(links).toHaveLength(hasGuide ? 1 : 0);
    }
  });
});
