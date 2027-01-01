// @vitest-environment jsdom
// R1-161, pull request 3: the parts of the detail pages and of the forms: the card, the grid of the
// cards, the grid of the fields, and the list of the parts of a long page.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DetailCard, DetailGrid, FormGrid, PartsList } from '../src/console/index.js';

function dom(node: ReactElement): HTMLElement {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(node);
  return host;
}

const ROWS = [
  { label: 'State', value: 'Draft' },
  { label: 'Name', value: <span lang="bn">নাম</span> },
];

describe('DetailCard', () => {
  it('TC-R1-161-31 a card with an id is a named section, and its rows are a list of terms', () => {
    const host = dom(
      <DetailCard id="files" title="Files" rows={ROWS}>
        <p>More</p>
      </DetailCard>,
    );
    const card = host.querySelector('section');
    expect(card?.id).toBe('files');
    expect(card?.getAttribute('aria-labelledby')).toBe('files-heading');
    expect(host.querySelector('h2')?.id).toBe('files-heading');
    expect(host.querySelector('h2')?.textContent).toBe('Files');
    expect([...host.querySelectorAll('dl > div > dt')].map((e) => e.textContent)).toEqual([
      'State',
      'Name',
    ]);
    expect(host.querySelector('dd [lang="bn"]')?.textContent).toBe('নাম');
    expect(host.querySelector('section > :last-child p')?.textContent).toBe('More');
  });

  it('TC-R1-161-31 a card with no id has no name, and a card with no title is not a section', () => {
    const unnamed = dom(<DetailCard title="Accounts" rows={ROWS} />);
    expect(unnamed.querySelector('section')?.hasAttribute('aria-labelledby')).toBe(false);
    expect(unnamed.querySelector('h2')?.textContent).toBe('Accounts');
    const plain = dom(<DetailCard rows={ROWS} />);
    expect(plain.querySelector('section, h2')).toBeNull();
    expect(plain.querySelectorAll('dt')).toHaveLength(2);
  });

  it('TC-R1-161-31 the card of a dangerous action has a class of its own', () => {
    const host = dom(
      <DetailCard id="x" title="Withdraw" tone="danger">
        <form />
      </DetailCard>,
    );
    expect(host.querySelector('section')?.classList.contains('rb-console-danger')).toBe(true);
    expect(host.querySelector('dl')).toBeNull();
  });

  it('TC-R1-161-31 the title can be a place for the focus', () => {
    const host = dom(
      <DetailCard id="x" title="Results" focusable>
        <p />
      </DetailCard>,
    );
    expect(host.querySelector('h2')?.getAttribute('tabindex')).toBe('-1');
  });
});

describe('the grids', () => {
  it('TC-R1-161-32 the grids only place their content', () => {
    const host = dom(
      <DetailGrid>
        <FormGrid>
          <input />
        </FormGrid>
      </DetailGrid>,
    );
    expect(host.querySelector('.rb-console-details > .rb-console-fields > input')).not.toBeNull();
    expect(host.querySelector('[role], [style]')).toBeNull();
  });
});

describe('PartsList', () => {
  const PARTS = [
    { id: 'details', title: 'Details' },
    { id: 'files', title: 'Files' },
  ];

  it('TC-R1-161-33 the list is a navigation with 1 plain link for each part', () => {
    const host = dom(
      <PartsList label="Parts of this page" parts={PARTS}>
        <p>content</p>
      </PartsList>,
    );
    const nav = host.querySelector('nav');
    expect(nav?.getAttribute('aria-label')).toBe('Parts of this page');
    expect([...host.querySelectorAll('nav li > a')].map((a) => a.getAttribute('href'))).toEqual([
      '#details',
      '#files',
    ]);
    // The list is before the content: a keyboard gets to it first.
    expect(nav?.nextElementSibling?.textContent).toBe('content');
  });

  it('TC-R1-161-33 2 parts with 1 id throw', () => {
    expect(() =>
      dom(
        <PartsList label="Parts" parts={[PARTS[0]!, PARTS[0]!]}>
          <p />
        </PartsList>,
      ),
    ).toThrow('PartsList');
  });
});
