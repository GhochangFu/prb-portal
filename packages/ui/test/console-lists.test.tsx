// @vitest-environment jsdom
// R1-161, pull request 2: the parts of the list pages: the table box, the filter bar, the link of a
// row and the badge of a state.
import { act, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleTable, FilterBar, RowLink, StateBadge } from '../src/console/index.js';

function dom(node: ReactElement): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(node);
  return host;
}

const COLUMNS = [
  { key: 'name', label: 'Name' },
  { key: 'count', label: 'Count', numeric: true },
  { key: 'open', label: 'Row', action: true },
] as const;
const ROWS = [
  { name: 'A', count: '1', open: <a href="/a">Open</a> },
  { name: 'B', count: '2', open: <a href="/b">Open</a> },
];

describe('ConsoleTable', () => {
  it('TC-R1-161-17 the table is in a named box that takes the focus', () => {
    const host = dom(<ConsoleTable caption="Rows" columns={COLUMNS} rows={ROWS} />);
    const box = host.querySelector('.rb-console-table');
    expect(box?.getAttribute('role')).toBe('region');
    expect(box?.getAttribute('aria-label')).toBe('Rows');
    expect(box?.getAttribute('tabindex')).toBe('0');
    expect(host.querySelector('caption')?.textContent).toBe('Rows');
    expect([...host.querySelectorAll('th')].map((th) => th.getAttribute('scope'))).toEqual([
      'col',
      'col',
      'col',
    ]);
    const classes = (selector: string): string[] =>
      [...host.querySelectorAll(selector)].map((e) => e.className);
    expect(classes('th')).toEqual(['', 'rb-num', 'rb-console-act']);
    expect(classes('tbody tr:first-child td')).toEqual(['', 'rb-num', 'rb-console-act']);
  });

  it('TC-R1-161-18 each value has the name of its column, and the table keeps its roles', () => {
    const host = dom(<ConsoleTable caption="Rows" columns={COLUMNS} rows={ROWS} />);
    expect(host.querySelector('.rb-console-cards')).not.toBeNull();
    const cells = [...host.querySelectorAll('tbody tr:first-child td')];
    expect(cells.map((td) => td.getAttribute('data-label'))).toEqual(['Name', 'Count', 'Row']);
    expect(cells.map((td) => td.getAttribute('role'))).toEqual(['cell', 'cell', 'cell']);
    expect(host.querySelector('table')?.getAttribute('role')).toBe('table');
    expect(host.querySelectorAll('[role="columnheader"]')).toHaveLength(3);

    const plain = dom(<ConsoleTable caption="Rows" columns={COLUMNS} rows={ROWS} cards={false} />);
    expect(plain.querySelector('.rb-console-cards')).toBeNull();
    expect(plain.querySelector('[data-label], [role="cell"]')).toBeNull();
  });

  it('TC-R1-161-17 (caption) a hidden caption is still the name of the table', () => {
    const host = dom(<ConsoleTable caption="Rows" captionHidden columns={COLUMNS} rows={ROWS} />);
    expect(host.querySelector('.rb-console-nocaption caption')?.textContent).toBe('Rows');
  });
});

describe('RowLink', () => {
  it('TC-R1-161-19 shows a short text and keeps the full name', () => {
    const button = dom(<RowLink href="/x" text="View the pair of A and B" show="View" />);
    const link = button.querySelector('a');
    expect(link?.getAttribute('href')).toBe('/x');
    expect(link?.className).toContain('rb-btn-secondary');
    expect(link?.textContent).toBe('View the pair of A and B');
    expect(link?.querySelector('.rb-sr')?.textContent).toBe(' the pair of A and B');

    const number = dom(<RowLink href="/x" text="View R26-000001" show="R26-000001" />);
    expect(number.querySelector('a')?.textContent).toBe('View R26-000001');
    expect(number.querySelector('.rb-sr')?.textContent).toBe('View ');
    expect(number.querySelector('.rb-btn')).toBeNull();
  });

  it('TC-R1-161-19 a short text that is not a part of the full name throws', () => {
    expect(() => dom(<RowLink href="/x" text="View the pair" show="Open" />)).toThrow('RowLink');
    expect(() => dom(<RowLink href="/x" text="View the pair" show="" />)).toThrow('RowLink');
  });
});

describe('StateBadge', () => {
  it('TC-R1-161-20 has its word and its tone', () => {
    const host = dom(<StateBadge tone="warning">Open</StateBadge>);
    expect(host.innerHTML).toBe('<span class="rb-badge rb-badge-warning">Open</span>');
  });
});

describe('FilterBar', () => {
  let host: HTMLElement;
  let root: Root;
  let phone = false;
  let onChange: (() => void) | undefined;

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return phone;
      },
      addEventListener: (_: string, fn: () => void) => {
        onChange = fn;
      },
      removeEventListener: () => {
        onChange = undefined;
      },
    }));
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  });

  const bar = (props: { active?: number; keepOpen?: boolean } = {}): ReactElement => (
    <FilterBar active={props.active ?? 0} keepOpen={props.keepOpen ?? false}>
      <form>
        <input />
      </form>
    </FilterBar>
  );
  const show = (node: ReactElement): void => {
    act(() => {
      root.render(node);
    });
  };
  const isOpen = (): boolean | undefined => host.querySelector('details')?.open;

  it('TC-R1-161-23 the HTML of the server is open, so it works with no JavaScript', () => {
    expect(dom(bar()).querySelector('details')?.hasAttribute('open')).toBe(true);
  });

  it('TC-R1-161-21 the bar stays open on a desktop', () => {
    phone = false;
    show(bar());
    expect(isOpen()).toBe(true);
  });

  it('TC-R1-161-22 the bar closes on a phone, and opens when the screen gets wide', () => {
    phone = true;
    show(bar());
    expect(isOpen()).toBe(false);
    phone = false;
    act(() => onChange?.());
    expect(isOpen()).toBe(true);
  });

  it('TC-R1-161-22 a bar with an error stays open on a phone', () => {
    phone = true;
    show(bar({ keepOpen: true }));
    expect(isOpen()).toBe(true);
  });

  it('TC-R1-161-22 the button shows how many filters are in use', () => {
    expect(dom(bar()).querySelector('summary')?.textContent).toBe('Filters');
    expect(dom(bar({ active: 2 })).querySelector('summary')?.textContent).toBe('Filters 2 in use');
  });
});
