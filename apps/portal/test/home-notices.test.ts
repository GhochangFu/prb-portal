// @vitest-environment jsdom
// The search in the notices of the home page (R1-97 Task A9): when it shows, and what it finds.
import { type Lang, t } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MANY, matches } from '../components/home/NoticeSearch.js';
import { Notices } from '../components/home/Notices.js';
import type { NoticeRow } from '../components/home/view.js';

function rowsOf(...texts: string[]): NoticeRow[] {
  return texts.map((text, index) => ({
    id: `open-t${String(index)}`,
    text,
    dateText: '9 March 2024',
    datetime: '2024-03-09T00:30:01.000Z',
    href: '/drives',
  }));
}

function many(count: number): NoticeRow[] {
  return rowsOf(...Array.from({ length: count }, (_, index) => `Notice ${String(index + 1)}`));
}

function show(lang: Lang, rows: NoticeRow[]) {
  const view = render(createElement(Notices, { lang, rows }));
  return {
    ...view,
    box: () => view.getByLabelText(t(lang, 'home.search.label')) as HTMLInputElement,
    status: () => view.getByRole('status').textContent,
    shown: () =>
      Array.from(view.container.querySelectorAll('.rb-home-notice:not([hidden]) a')).map(
        (link) => link.textContent,
      ),
    type: (value: string) => {
      fireEvent.change(view.getByRole('textbox'), { target: { value } });
    },
  };
}

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

// য় as 1 code point, and as য and the nukta.
const YYA = '\u09df';
const YA_NUKTA = '\u09af\u09bc';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the search in the notices', () => {
  it('TC-R1-97-34 the search shows from 4 notices', () => {
    expect(MANY).toBe(4);
    for (const lang of ['en', 'bn'] as const) {
      for (const count of [0, 1, 3, 4, 50]) {
        const view = show(lang, many(count));
        const found = count >= 4 ? 1 : 0;
        const label = `${lang} ${String(count)}`;
        expect(view.queryAllByRole('textbox'), label).toHaveLength(found);
        expect(view.queryAllByText(t(lang, 'home.search.label')), label).toHaveLength(found);
        // The clear button shows only while the box has a text.
        expect(view.queryAllByRole('button'), label).toHaveLength(0);
        if (found === 1) {
          view.type('n');
          expect(view.queryAllByRole('button'), label).toHaveLength(1);
          view.type('');
          expect(view.queryAllByRole('button'), label).toHaveLength(0);
        }
        expect(view.container.querySelectorAll('.rb-home-notice'), label).toHaveLength(count);
        view.unmount();
      }
    }
  });

  it('TC-R1-97-34 the server markup has each notice and the live region, and no control', () => {
    const root = document.createElement('div');
    root.innerHTML = renderToString(createElement(Notices, { lang: 'en', rows: many(4) }));
    expect(root.querySelectorAll('.rb-home-notice:not([hidden])')).toHaveLength(4);
    expect(root.querySelectorAll('[role="status"]')).toHaveLength(1);
    expect(root.querySelector('[role="status"]')?.textContent).toBe('');
    expect(root.querySelectorAll('label, input, button')).toHaveLength(0);
    // The empty region takes no space until the page is hydrated.
    expect(root.querySelector('.rb-home-search')?.hasAttribute('hidden')).toBe(true);
  });

  it('TC-R1-97-35 the search is plain text', () => {
    const row = (text: string): NoticeRow => rowsOf(text)[0] as NoticeRow;
    expect(YYA).not.toBe(YA_NUKTA);
    for (const [name, query] of [
      [YYA, YA_NUKTA],
      [YA_NUKTA, YYA],
    ] as const) {
      expect(matches(row(`আবেদন: সম${name}`), `সম${query}`)).toBe(true);
      expect(matches(row('আবেদন চলছে'), query)).toBe(false);
    }
    expect(matches(row('Open: WBP SI'), '  wbp si ')).toBe(true);
    expect(matches(row('Open'), '   ')).toBe(true);
    expect(matches(row('abc'), '.*')).toBe(false);
    expect(matches(row('a.*b (c)'), '.*B (')).toBe(true);

    const view = show('en', rowsOf('One <b> (x', 'Two', 'Three', 'Four'));
    expect(view.box().type).toBe('text');
    const long = 'z'.repeat(500);
    for (const [value, shown] of [
      ['<b>', ['One <b> (x']],
      ['(', ['One <b> (x']],
      ['.*', []],
      [long, []],
    ] as const) {
      view.type(value);
      expect(view.shown(), value).toEqual(shown);
      wait(400);
      expect(view.container.querySelectorAll('b')).toHaveLength(0);
    }
    expect(view.status()).toBe(`No notice has "${long}".`);
  });

  it('TC-R1-97-35 the live region gets 1 text, 400 ms after the last key', () => {
    const view = show('bn', rowsOf(`সম${YYA} ১`, `সম${YYA} ২`, 'তিন', 'চার'));
    const region = view.getByRole('status');
    expect(view.status()).toBe('');
    view.type('স');
    wait(399);
    view.type(`সম${YA_NUKTA}`);
    wait(399);
    expect(view.status()).toBe('');
    expect(view.shown()).toHaveLength(2);
    wait(1);
    expect(view.status()).toBe('২টি নোটিশ');
    view.type('তিন');
    wait(400);
    expect(view.status()).toBe('১টি নোটিশ');
    view.type('xyz');
    wait(400);
    expect(view.status()).toBe('কোনো নোটিশে "xyz" নেই।');
    expect(view.getByRole('status')).toBe(region);
  });

  it('TC-R1-97-33 (unit) the clear button and Escape show each notice again', () => {
    const view = show('en', many(4));
    for (const clear of [
      () => fireEvent.click(view.getByRole('button', { name: 'Clear the search' })),
      () => fireEvent.keyDown(view.box(), { key: 'Escape' }),
    ]) {
      view.type('zzz');
      wait(400);
      expect(view.shown()).toEqual([]);
      expect(view.status()).toBe('No notice has "zzz".');
      // A text that waits does not come after the clear.
      view.type('zz');
      clear();
      expect(view.shown()).toHaveLength(4);
      expect(view.box().value).toBe('');
      expect(document.activeElement).toBe(view.box());
      expect(view.queryAllByRole('button')).toHaveLength(0);
      expect(view.status()).toBe('');
      wait(1000);
      expect(view.status()).toBe('');
    }
  });
});
