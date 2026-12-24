// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EmptyState } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const title = 'You have no admit card yet';
const body = 'Your admit card shows here when the Board issues it.';

describe('EmptyState', () => {
  it('TC-R1-38-66 (a) the h3, the body, 1 link; no image and no svg', () => {
    const host = markup(
      <EmptyState
        title={title}
        body={body}
        action={{ label: 'See open advertisements', href: '/advertisements' }}
      />,
    );
    const empty = host.querySelector('.rb-empty');
    expect(textOf(empty?.querySelector('h3'))).toBe(title);
    expect(textOf(empty?.querySelector('p'))).toBe(body);
    const links = host.querySelectorAll('a');
    expect(links).toHaveLength(1);
    expect(textOf(links[0])).toBe('See open advertisements');
    expect(links[0]?.getAttribute('href')).toBe('/advertisements');
    expect(links[0]?.getAttribute('class')).toBe('rb-btn rb-btn-secondary');
    expect(host.querySelector('img')).toBeNull();
    // No svg other than an icon before a text label: this component has none.
    expect(host.querySelector('svg')).toBeNull();
  });

  it('TC-R1-38-66 (b) no action: no link and no button', () => {
    const host = markup(<EmptyState title={title} body={body} />);
    expect(host.querySelector('a')).toBeNull();
    expect(host.querySelector('button')).toBeNull();
    expect(textOf(host.querySelector('.rb-empty h3'))).toBe(title);
  });

  it('TC-R1-23-33 (level) headingLevel 2 gives an h2; the default stays h3', () => {
    const host = markup(<EmptyState title={title} body={body} headingLevel={2} />);
    expect(textOf(host.querySelector('.rb-empty h2'))).toBe(title);
    expect(host.querySelector('.rb-empty h3')).toBeNull();
    expect(
      markup(<EmptyState title={title} body={body} />).querySelector('.rb-empty h3'),
    ).not.toBeNull();
  });

  it('TC-R1-97-64 (body) no body: only the title, and no empty line', () => {
    const host = markup(<EmptyState title={title} headingLevel={2} />);
    expect(textOf(host.querySelector('.rb-empty'))).toBe(title);
    expect(host.querySelector('p')).toBeNull();
  });

  it('TC-R1-38-66 (fixture) the empty-state fixture', () => {
    const host = markup(contentFixtures['empty-state']?.render(fixtureQuery()) ?? null);
    expect(host.querySelector('.rb-empty h3')).not.toBeNull();
    expect(host.querySelector('img')).toBeNull();
  });
});
