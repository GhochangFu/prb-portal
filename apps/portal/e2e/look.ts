// LOOK(page) of the test-case file of R1-97: the checks of the look of 1 page in the 3 themes, the
// 2 languages, the 5 widths and the 3 text sizes. The caller opens the page and logs in; the
// functions here load it and measure it.
import { loadSiteSettings } from '@prb/ui';
import { contrastRatio, findReflowProblems } from '@prb/ui/testing';
import { expect, type BrowserContext, type Page } from '@playwright/test';
import { axeViolations, collectCspMessages, setDisplayCookies, THEMES } from './helpers';

/** The helpline of the Board (R1-104): a telephone number has Latin digits in the 2 languages. */
const HELPLINE = loadSiteSettings().helpline;

export const LOOK_WIDTHS = [320, 375, 768, 1024, 1366] as const;
const PAIR_WIDTHS = [375, 1366] as const;
const SIZES = ['90', '100', '120'] as const;
const LANGS = ['en', 'bn'] as const;
const NOTHING = ':not(*)';
/** The height of 1 line of the text of a link at the smallest text size (90 %), in px. */
const TEXT_LINE = 16.9;
/** The same for a link in a hint or in the error summary: their text is smaller. */
const HINT_LINE = 14.9;

export interface LookOptions {
  /** The origin of the page, without a slash at the end. */
  readonly origin: string;
  /** The path in a language, for example `/` and `/bn`. */
  readonly path: (lang: 'en' | 'bn') => string;
  /** The elements of `main` with a navy or orange ground: the ring there is focus-ring-inverse. */
  readonly inverse: string;
  /** The bands, panels and tiles that must have a visible border in High contrast. */
  readonly bordered: string;
  /** The check reads more texts, controls and icons than this number. An empty page has only a few. */
  readonly morePaintsThan?: number;
  /**
   * The parts of an earlier item that do not follow a rule of LOOK. The page has all other checks for
   * them. With no value, each part of the page follows each rule.
   */
  readonly known?: {
    /** Titles with a line that is lower than the box of the font: the text is not cut. */
    readonly lowLines?: string;
    /** Links in a text or in a list: they are 1 line of text high (`TEXT_LINE`). */
    readonly textLinks?: string;
    /** Links in the smaller text of a hint or of the error summary: 1 line high (`HINT_LINE`). */
    readonly hintLinks?: string;
    /** Marks with a ring that is a `box-shadow`, also in High contrast. */
    readonly rings?: string;
    /** Buttons that look like a link: an underlined text with no border and no fill. */
    readonly textButtons?: string;
    /** Fields with an arrow that is a gradient, also in High contrast (`.rb-select`). */
    readonly arrows?: string;
    /** The stored values of the test data in Latin letters: a Bengali page shows them as they are. */
    readonly stored?: readonly string[];
    /** Texts that end with an ellipsis; the full text is in their `title`. */
    readonly ellipsis?: string;
    /** Separators with no meaning (`aria-hidden`): no text contrast. */
    readonly separators?: string;
    /** The origin of the file store: the previews of the uploaded files. */
    readonly files?: string;
  };
  /** The steps to the state of the page, after each load (for a state that has no path). */
  readonly prepare?: (page: Page, lang: 'en' | 'bn') => Promise<void>;
  /** The checks that only this page has. */
  readonly also?: (page: Page, lang: 'en' | 'bn', label: string) => Promise<void>;
}

async function settled(page: Page): Promise<void> {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.locator('.rb-bar-panel[data-open]').waitFor({ state: 'attached' });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
}

/** The texts of `main` that are cut, and the pairs of texts that are on top of each other. */
function findTextProblems(lowLines: string): string[] {
  const problems: string[] = [];
  const lines: { text: string; element: Element; box: DOMRect }[] = [];
  const main = document.querySelector('main');
  if (main === null) return ['no main'];
  for (const element of Array.from(main.querySelectorAll<HTMLElement>('*'))) {
    if (element.getClientRects().length === 0) continue;
    const own = Array.from(element.childNodes).filter(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
    );
    const box = element.getBoundingClientRect();
    if (own.length === 0 || (box.width <= 1 && box.height <= 1)) continue;
    // A visually hidden part (1 x 1 px), for example the head of a table on a phone.
    let hidden = false;
    for (
      let node = element.parentElement;
      node !== null && node !== main;
      node = node.parentElement
    )
      hidden ||= node.clientWidth <= 1 && getComputedStyle(node).overflow === 'hidden';
    if (hidden) continue;
    const text = element.textContent.trim().slice(0, 50);
    if (getComputedStyle(element).display !== 'inline') {
      if (element.scrollWidth > element.clientWidth + 1) problems.push(`cut width: ${text}`);
      if (element.scrollHeight > element.clientHeight + 1 && !element.matches(lowLines))
        problems.push(`cut height: ${text}`);
    }
    for (const node of own) {
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const line of Array.from(range.getClientRects()))
        lines.push({ text, element, box: line });
    }
  }
  // The box of a line has the full height of the font: compare the middle half of each line.
  for (const [index, a] of lines.entries()) {
    for (const b of lines.slice(index + 1)) {
      const x = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left);
      const y =
        Math.min(a.box.bottom - a.box.height / 4, b.box.bottom - b.box.height / 4) -
        Math.max(a.box.top + a.box.height / 4, b.box.top + b.box.height / 4);
      if (a.element !== b.element && x > 1 && y > 1)
        problems.push(`overlap: ${a.text} / ${b.text}`);
    }
  }
  return problems;
}

interface Target {
  name: string;
  width: number;
  height: number;
  mainButton: boolean;
  textLink: boolean;
  hintLink: boolean;
}

/** The texts of findReflowProblems for the elements that end with an ellipsis and have a title. */
function readEllipsis(ellipsis: string): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>(ellipsis))
    .filter((element) => element.title === element.textContent)
    .map(
      (element) =>
        `${element.tagName.toLowerCase()}: text cut (scrollWidth ${String(element.scrollWidth)} > clientWidth ${String(element.clientWidth)})`,
    );
}

/** Each visible link, button and field of the page, except the skip link that has no focus. */
function readTargets([textLinks, hintLinks]: readonly [string, string]): Target[] {
  const out: Target[] = [];
  const all = document.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea');
  // A click on the label of a radio button, a checkbox or a file field is a click on the field.
  const targets = Array.from(all, (element) =>
    element.matches('[type="radio"], [type="checkbox"], [type="file"]')
      ? (element.closest('label') ?? element)
      : element,
  );
  for (const element of targets) {
    const box = element.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1 || box.bottom + window.scrollY <= 0) continue;
    out.push({
      name: `${element.tagName.toLowerCase()} ${element.id || element.textContent.trim().slice(0, 40)}`,
      width: box.width,
      height: box.height,
      mainButton: element.matches('main .rb-btn'),
      textLink: element.matches(textLinks),
      hintLink: element.matches(hintLinks),
    });
  }
  return out;
}

interface Paint {
  name: string;
  kind: 'text' | 'edge';
  /** The colours of the part: 1 of them must have the contrast (a border, or the fill). */
  colours: string[];
  /** The colours of the ground: each of them (a gradient has 2 or more). */
  grounds: string[];
}

/** The colours of the texts, of the edges of the controls and of the icons of `main`. */
function readPaints([textButtons, separators]: readonly [string, string]): Paint[] {
  const clear = (colour: string): boolean =>
    colour === 'transparent' || /^rgba\(.*, 0\)$/.test(colour);
  const fillOf = (element: Element): string[] => {
    const style = getComputedStyle(element);
    if (style.backgroundImage.includes('gradient')) {
      return style.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [];
    }
    return clear(style.backgroundColor) ? [] : [style.backgroundColor];
  };
  const groundOf = (from: Element | null): string[] => {
    for (let node = from; node !== null; node = node.parentElement) {
      const fill = fillOf(node);
      if (fill.length > 0) return fill;
    }
    return ['rgb(255, 255, 255)'];
  };
  const out: Paint[] = [];
  const seen = new Set<string>();
  const add = (paint: Paint): void => {
    const key = [paint.kind, ...paint.colours, '/', ...paint.grounds].join();
    if (!seen.has(key)) out.push(paint);
    seen.add(key);
  };
  for (const element of Array.from(document.querySelectorAll<HTMLElement>('main, main *'))) {
    if (element.getClientRects().length === 0) continue;
    const style = getComputedStyle(element);
    const name = `${element.tagName.toLowerCase()} ${element.textContent.trim().slice(0, 40)}`;
    const own = Array.from(element.childNodes).some(
      (node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? '').trim() !== '',
    );
    if (own && !element.matches(separators))
      add({ name, kind: 'text', colours: [style.color], grounds: groundOf(element) });
    if (element.matches('svg')) {
      add({ name: 'icon', kind: 'edge', colours: [style.color], grounds: groundOf(element) });
    }
    if (element.matches('.rb-btn, input, select, textarea') && !element.matches(textButtons)) {
      // A visually hidden file field: its label is the button.
      if (element.clientWidth <= 1) continue;
      const border = parseFloat(style.borderTopWidth) > 0 ? [style.borderTopColor] : [];
      const colours = [...border, ...fillOf(element)].filter((colour) => !clear(colour));
      add({ name, kind: 'edge', colours, grounds: groundOf(element.parentElement) });
    }
  }
  return out;
}

/** What `main` must not have in High contrast, and the bands, panels and tiles with no visible border. */
function findContrastProblems([bordered, rings, arrows]: readonly [string, string, string]): {
  effects: string[];
  borders: Paint[];
} {
  const effects: string[] = [];
  for (const element of Array.from(document.querySelectorAll('main, main *'))) {
    const style = getComputedStyle(element);
    const name = `${element.tagName.toLowerCase()}.${element.getAttribute('class') ?? ''}`;
    if (style.backgroundImage.includes('gradient') && !element.matches(arrows))
      effects.push(`${name}: gradient`);
    if (style.boxShadow !== 'none' && !element.matches(rings)) effects.push(`${name}: box-shadow`);
    if (style.textShadow !== 'none') effects.push(`${name}: text-shadow`);
  }
  const borders = Array.from(document.querySelectorAll(bordered), (element) => {
    const style = getComputedStyle(element);
    const shown = parseFloat(style.borderBottomWidth) >= 1 && style.borderBottomStyle !== 'none';
    return {
      name: element.getAttribute('class') ?? '',
      kind: 'edge' as const,
      colours: shown ? [style.borderBottomColor] : [],
      grounds: [style.backgroundColor],
    };
  });
  return { effects, borders };
}

function expectContrast(paints: readonly Paint[], text: number, label: string): void {
  for (const paint of paints) {
    const least = Math.max(
      0,
      ...paint.colours.map((colour) =>
        Math.min(...paint.grounds.map((ground) => contrastRatio(colour, ground))),
      ),
    );
    expect
      .soft(least, `${label} ${paint.kind} ${paint.name} ${paint.colours.join()}`)
      .toBeGreaterThanOrEqual(paint.kind === 'text' ? text : 3);
  }
}

/** The visible texts and names with a Latin letter or digit that are not in [lang=en] or .rb-id. */
function findLatin(stored: readonly string[]): string[] {
  const found: string[] = [];
  const isLatin = (text: string): boolean =>
    /[A-Za-z0-9]/.test(stored.reduce((rest, value) => rest.replaceAll(value, ''), text));
  // A-, A and A+ are the signs of the buttons of the text size; their names are in Bengali. The name
  // of the candidate in the header stays as the candidate typed it.
  // The page with JavaScript does not show the text of a noscript.
  const outside =
    '[lang="en"], .rb-id, script, style, noscript, button[name="size"], .rb-header-user-name';
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = (node.textContent ?? '').trim();
    if (isLatin(text) && node.parentElement?.closest(outside) === null) found.push(text);
  }
  for (const element of Array.from(document.querySelectorAll('main [aria-label], main [title]'))) {
    const text = `${element.getAttribute('aria-label') ?? ''}${element.getAttribute('title') ?? ''}`;
    if (isLatin(text) && element.closest(outside) === null) found.push(text);
  }
  return found;
}

/** The heading levels in the order of the page. */
async function expectHeadings(page: Page, label: string): Promise<void> {
  const levels = await page
    .locator('h1:visible, h2:visible, h3:visible, h4:visible, h5:visible, h6:visible')
    .evaluateAll((all) => all.map((heading) => Number(heading.tagName.slice(1))));
  expect.soft(levels.filter((level) => level === 1).length, `${label} h1`).toBe(1);
  for (const [index, level] of levels.entries()) {
    const before = levels[index - 1] ?? level;
    expect.soft(level, `${label} heading ${String(index)}`).toBeLessThanOrEqual(before + 1);
  }
}

/** Tab reaches each control of the page in the order of the page, and each has the correct ring. */
async function expectFocus(page: Page, inverse: string, label: string): Promise<void> {
  const wanted = await page.evaluate(() => {
    const selector = 'a[href], button, input, select, textarea, summary, [tabindex="0"]';
    const list = Array.from(document.querySelectorAll<HTMLElement>(selector)).filter(
      (element) =>
        element.getClientRects().length > 0 &&
        element.checkVisibility() &&
        !element.matches(':disabled'),
    );
    // Tab stops 1 time in a group of radio buttons: at the checked one, or at the first one.
    const stops = list.filter((element) => {
      if (!(element instanceof HTMLInputElement) || element.type !== 'radio') return true;
      const group = list.filter(
        (one): one is HTMLInputElement =>
          one instanceof HTMLInputElement && one.type === 'radio' && one.name === element.name,
      );
      return element === (group.find((one) => one.checked) ?? group[0]);
    });
    for (const [index, element] of stops.entries()) element.dataset['look'] = String(index);
    // The next Tab starts at the top of the page.
    window.scrollTo(0, 0);
    (document.activeElement as HTMLElement | null)?.blur();
    return stops.map((element) => (element.id || element.textContent.trim()).slice(0, 40));
  });
  for (const [index, name] of wanted.entries()) {
    await page.keyboard.press('Tab');
    const focused = await page.evaluate((onInverse) => {
      const element = document.activeElement as HTMLElement | null;
      if (element === null) return null;
      const style = getComputedStyle(element);
      const root = getComputedStyle(document.documentElement);
      const probe = document.createElement('i');
      const inMain = element.closest('main') !== null;
      const token = element.closest(onInverse) === null ? 'focus-ring' : 'focus-ring-inverse';
      probe.setAttribute('hidden', '');
      document.body.append(probe);
      probe.style.setProperty('color', root.getPropertyValue(`--${token}`));
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return {
        index: element.dataset['look'],
        ring: `${style.outlineWidth} ${style.outlineStyle} ${style.outlineColor}`,
        // The menu bar and the footer have their own test (TC-R1-38-78).
        expected: `3px solid ${inMain ? colour : style.outlineColor}`,
      };
    }, inverse);
    expect(focused?.index, `${label} Tab ${String(index)} ${name}`).toBe(String(index));
    expect.soft(focused?.ring, `${label} ring of ${name}`).toBe(focused?.expected);
  }
}

/** The frame of the shell and the datetime of each time element. */
async function expectShell(page: Page, label: string): Promise<void> {
  await expect.soft(page.getByRole('banner'), label).toHaveCount(1);
  await expect.soft(page.locator('main'), label).toHaveCount(1);
  await expect.soft(page.locator('main#main'), label).toHaveCount(1);
  await expect.soft(page.getByRole('contentinfo'), label).toHaveCount(1);
  const first = page.locator('a[href], button').first();
  await expect.soft(first, label).toHaveAttribute('href', '#main');
  const times = await page
    .locator('main time')
    .evaluateAll((all) => all.map((time) => time.getAttribute('datetime') ?? ''));
  for (const time of times) {
    const at = Date.parse(time);
    expect.soft(Number.isNaN(at) ? 'no time' : new Date(at).toISOString(), label).toBe(time);
  }
}

/** The checks that the size, the width and the language can change. */
async function expectLayout(
  page: Page,
  width: number,
  size: string,
  label: string,
  known: NonNullable<LookOptions['known']>,
): Promise<void> {
  const cut = await page.evaluate(readEllipsis, known.ellipsis ?? NOTHING);
  const reflow = await page.evaluate(findReflowProblems, width);
  expect
    .soft(
      reflow.filter((one) => !cut.includes(one)),
      `${label} reflow`,
    )
    .toEqual([]);
  expect
    .soft(await page.evaluate(findTextProblems, known.lowLines ?? NOTHING), `${label} texts`)
    .toEqual([]);
  const least = width < 768 ? 43.9 : 24;
  const links = [known.textLinks ?? NOTHING, known.hintLinks ?? NOTHING] as const;
  for (const target of await page.evaluate(readTargets, links)) {
    const name = `${label} ${target.name}`;
    const line = target.hintLink ? HINT_LINE : TEXT_LINE;
    expect
      .soft(Math.min(target.width, target.height), name)
      .toBeGreaterThanOrEqual(target.hintLink || target.textLink ? line : least);
    if (width >= 768 && size === '100' && target.mainButton) {
      expect.soft(target.height, `${name} height`).toBeCloseTo(38, 0);
    }
  }
}

/** LOOK(page): the page is in `context`; a session of the context stays. */
export async function expectLook(
  context: BrowserContext,
  options: LookOptions,
  name: string,
): Promise<void> {
  const { origin, path, inverse, bordered, morePaintsThan = 3, known = {} } = options;
  const rings = known.rings ?? NOTHING;
  const arrows = known.arrows ?? NOTHING;
  const textButtons = known.textButtons ?? NOTHING;
  const separators = known.separators ?? NOTHING;
  const page = await context.newPage();
  const csp = collectCspMessages(page);
  const foreign: string[] = [];
  page.on('request', (request) => {
    const url = request.url();
    if (
      !url.startsWith(`${origin}/`) &&
      !url.startsWith('data:') &&
      !(known.files !== undefined && url.startsWith(`${known.files}/`))
    )
      foreign.push(url);
  });
  const load = async (lang: 'en' | 'bn', label: string): Promise<void> => {
    const res = await page.goto(`${origin}${path(lang)}`);
    expect(res?.status(), label).toBe(200);
    await settled(page);
    if (options.prepare !== undefined) {
      await options.prepare(page, lang);
      await settled(page);
    }
  };

  // Each (theme, language) at 375 and 1366 px.
  for (const theme of THEMES) {
    await setDisplayCookies(context, { theme, size: '100' }, origin);
    for (const lang of LANGS) {
      for (const width of PAIR_WIDTHS) {
        const label = `${name} ${theme} ${lang} ${String(width)}`;
        await page.setViewportSize({ width, height: 800 });
        await load(lang, label);
        expect.soft(await axeViolations(page), `${label} axe`).toEqual([]);
        await expectLayout(page, width, '100', label, known);
        await expectHeadings(page, label);
        await expectShell(page, label);
        const paints = await page.evaluate(readPaints, [textButtons, separators] as const);
        expect(paints.length, label).toBeGreaterThan(morePaintsThan);
        expectContrast(paints, theme === 'contrast' ? 7 : 4.5, label);
        if (theme === 'contrast') {
          const { effects, borders } = await page.evaluate(findContrastProblems, [
            bordered,
            rings,
            arrows,
          ] as const);
          expect.soft(effects, `${label} effects`).toEqual([]);
          expect(borders.length, label).toBeGreaterThan(0);
          expectContrast(borders, 7, `${label} border`);
        }
        if (lang === 'bn') {
          expect
            .soft(
              await page.evaluate(findLatin, [HELPLINE, ...(known.stored ?? [])]),
              `${label} Latin`,
            )
            .toEqual([]);
        }
        // The document only: Next.js has a style in the shadow root of <next-route-announcer>.
        const styled = await page.evaluate(() =>
          Array.from(document.querySelectorAll('[style]:not(next-route-announcer)'), (element) =>
            element.outerHTML.slice(0, 120),
          ),
        );
        expect.soft(styled, `${label} style attribute`).toEqual([]);
        await options.also?.(page, lang, label);
        await expectFocus(page, inverse, label);
      }
    }
  }

  // Each (width, size, language) in Light.
  for (const size of SIZES) {
    await setDisplayCookies(context, { theme: 'light', size }, origin);
    for (const lang of LANGS) {
      await load(lang, `${name} ${size} ${lang}`);
      for (const width of LOOK_WIDTHS) {
        const label = `${name} light ${lang} ${size} ${String(width)}`;
        await page.setViewportSize({ width, height: 800 });
        await expectLayout(page, width, size, label, known);
        await expectHeadings(page, label);
        // The smallest page with the largest text.
        if (width === 320 && size === '120') {
          expect.soft(await axeViolations(page), `${label} axe`).toEqual([]);
        }
      }
    }
  }

  // The colours of the user, and no motion.
  await setDisplayCookies(context, { theme: 'light', size: '100' }, origin);
  await page.emulateMedia({ forcedColors: 'active', reducedMotion: 'reduce' });
  for (const width of PAIR_WIDTHS) {
    const label = `${name} forced colours ${String(width)}`;
    await page.setViewportSize({ width, height: 800 });
    await load('en', label);
    await expectLayout(page, width, '100', label, known);
    const moving = await page.locator('main, main *').evaluateAll((all) =>
      all
        .filter((element) => {
          const style = getComputedStyle(element);
          const still = (value: string): boolean => /^0s(, 0s)*$/.test(value);
          return !still(style.transitionDuration) || !still(style.animationDuration);
        })
        .map((element) => element.outerHTML.slice(0, 80)),
    );
    expect.soft(moving, `${label} motion`).toEqual([]);
    const { borders, effects } = await page.evaluate(findContrastProblems, [
      `main .rb-btn:not(${textButtons}), ${bordered}`,
      rings,
      arrows,
    ] as const);
    expect
      .soft(
        effects.filter((one) => /gradient/.test(one)),
        `${label} gradient`,
      )
      .toEqual([]);
    expectContrast(borders, 7, `${label} border`);
  }

  // The container of 1320 px.
  await page.setViewportSize({ width: 1600, height: 900 });
  const footer = await page.locator('.rb-footer-row').first().boundingBox();
  expect.soft(footer?.width, `${name} container`).toBe(1320);

  expect(csp, `${name} CSP`).toEqual([]);
  expect(foreign, `${name} other hosts`).toEqual([]);
  await page.close();
}
