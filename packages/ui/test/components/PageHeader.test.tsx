// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { PageHeader } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

describe('PageHeader', () => {
  it('TC-R1-38-43 (a) one h1, the meta line and the lead after it, 1 primary and 1 secondary action', () => {
    const host = markup(
      <PageHeader
        title="Apply for Constable"
        meta="Advt. no. WBPRB/CON/2026/01"
        lead="Read the advertisement before you apply."
        actions={[
          { label: 'Download advertisement (PDF)', href: '/advt.pdf', variant: 'secondary' },
          { label: 'Apply now', href: '/apply', variant: 'primary' },
        ]}
      />,
    );
    const head = host.querySelector('.rb-pagehead');
    expect(head).not.toBeNull();
    const h1s = host.querySelectorAll('h1');
    expect(h1s).toHaveLength(1);
    expect(textOf(h1s[0])).toBe('Apply for Constable');
    const meta = host.querySelector('.rb-pagehead-meta');
    const lead = host.querySelector('.rb-pagehead-lead');
    expect(textOf(meta)).toBe('Advt. no. WBPRB/CON/2026/01');
    expect(textOf(lead)).toBe('Read the advertisement before you apply.');
    // The meta line comes after the h1 (never above it); the lead comes after the meta.
    expect(h1s[0]?.nextElementSibling).toBe(meta);
    expect(meta?.nextElementSibling).toBe(lead);
    const primary = host.querySelectorAll('.rb-btn-primary');
    const secondary = host.querySelectorAll('.rb-btn-secondary');
    expect(primary).toHaveLength(1);
    expect(secondary).toHaveLength(1);
    expect(primary[0]?.tagName).toBe('A');
    expect(primary[0]?.getAttribute('href')).toBe('/apply');
    expect(textOf(primary[0])).toBe('Apply now');
    expect(primary[0]?.closest('.rb-pagehead-actions')).not.toBeNull();
  });

  it('TC-R1-38-43 (b) 2 primary actions throw', () => {
    expect(() =>
      markup(
        <PageHeader
          title="Apply for Constable"
          actions={[
            { label: 'Apply now', href: '/apply', variant: 'primary' },
            { label: 'Pay fee', href: '/pay', variant: 'primary' },
          ]}
        />,
      ),
    ).toThrow(new Error('PageHeader: at most one primary action'));
  });

  it('TC-R1-38-43 (more) only a title: no meta, no lead, no actions', () => {
    const host = markup(<PageHeader title="My applications" />);
    expect(textOf(host.querySelector('h1'))).toBe('My applications');
    expect(host.querySelector('.rb-pagehead-meta')).toBeNull();
    expect(host.querySelector('.rb-pagehead-lead')).toBeNull();
    expect(host.querySelector('.rb-pagehead-actions')).toBeNull();
  });

  it('TC-R1-38-43 (fixture) the page-header fixture', () => {
    const host = markup(contentFixtures['page-header']?.render(fixtureQuery()) ?? null);
    expect(host.querySelectorAll('h1')).toHaveLength(1);
    expect(host.querySelectorAll('.rb-btn-primary').length).toBeLessThanOrEqual(1);
  });
});
