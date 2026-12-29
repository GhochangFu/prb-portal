// @vitest-environment jsdom
// R1-58 Task 11: the side column and the main grid of layout A (revamp §6.2 item 4), and the labels
// of the fixture `layout-a` (TC-R1-58-34).
import bn from '../../i18n/bn.json' with { type: 'json' };
import { describe, expect, it } from 'vitest';
import { LONGEST_LABEL_KEYS } from '../../src/fixtures/layout.js';
import { LA } from '../../src/fixtures/sample.js';
import { renderToStaticMarkup } from 'react-dom/server';
import { EligibilityCard, EligibilityTable, SideColumn } from '../../src/layout/SideColumn.js';
import { WorkspaceLayout } from '../../src/layout/WorkspaceLayout.js';
import { markup, textOf } from '../support/content-dom.js';
import { R1_142_KEYS, R1_61_KEYS, R1_93_KEYS } from '../support/i18n-later.js';

const HELP = {
  information: '/help#information',
  howToApply: '/help#how',
  faq: '/help#faq',
  query: '/help#query',
};

describe('SideColumn', () => {
  it('TC-R1-150-05 the guide of the drive opens in a new tab, and its name says so', () => {
    for (const [lang, name] of [
      ['en', 'How to apply (opens in a new tab)'],
      ['bn', 'কীভাবে আবেদন করবেন (নতুন ট্যাবে খোলে)'],
    ] as const) {
      const guide = '/drives/t_guide/how-to-apply#step-form-personal';
      const host = markup(
        <SideColumn
          lang={lang}
          eligibility={[]}
          help={{ ...HELP, howToApply: guide, howToApplyNewTab: true }}
        />,
      );
      const links = [...host.querySelectorAll('.rb-sidelinks a')];
      expect(links.map((a) => a.getAttribute('href'))).toEqual([
        HELP.information,
        guide,
        HELP.faq,
        HELP.query,
      ]);
      expect(links.map((a) => a.getAttribute('target'))).toEqual([null, '_blank', null, null]);
      expect(links.map((a) => a.getAttribute('rel'))).toEqual([null, 'noopener', null, null]);
      expect(links[1]?.textContent).toBe(name);
      expect(links[1]?.querySelector('.rb-sr')?.textContent).toMatch(/^ \(.+\)$/);
    }
  });

  it('TC-R1-150-06 with no guide the link is as before: no new tab', () => {
    const host = markup(<SideColumn lang="en" eligibility={[]} help={HELP} />);
    expect(host.querySelector('[target], [rel], .rb-sr')).toBeNull();
    expect(textOf(host)).not.toContain('new tab');
  });

  it('TC-R1-58-36 side column cards: Eligibility check and Help', () => {
    const host = markup(<SideColumn lang="en" eligibility={LA.eligibility} help={HELP} />);
    expect(host.firstElementChild?.className).toBe('rb-sidecol rb-compact');
    const sections = [...host.querySelectorAll('section')];
    expect(sections.map((section) => textOf(section.querySelector('h2')))).toEqual([
      'Eligibility check',
      'Help',
    ]);
    for (const section of sections) {
      const heading = section.querySelector('h2');
      expect(section.getAttribute('aria-labelledby')).toBe(heading?.id);
    }
    const tables = host.querySelectorAll('table');
    expect(tables).toHaveLength(1);
    const table = tables[0];
    expect([...(table?.querySelectorAll('thead th[scope="col"]') ?? [])].map(textOf)).toEqual([
      'Rule',
      'Result',
    ]);
    const rows = [...(table?.querySelectorAll('tbody tr') ?? [])];
    expect(rows).toHaveLength(2);
    expect(textOf(rows[0]?.querySelector('th[scope="row"]'))).toContain(
      'Age on 1 January 2026: 18 to 27 years',
    );
    expect(textOf(rows[0]?.querySelector('.rb-sidetable-value'))).toBe('You are 23 years 4 months');
    expect(textOf(rows[1]?.querySelector('th[scope="row"]'))).toContain('Height: 167 cm or more');
    const ok = rows[0]?.querySelector('td .rb-badge.rb-badge-success');
    expect(textOf(ok)).toBe('Meets the rule');
    expect(ok?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    const no = rows[1]?.querySelector('td .rb-badge.rb-badge-danger');
    expect(textOf(no)).toBe('Does not meet the rule');
    expect(no?.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');

    const links = [...(sections[1]?.querySelectorAll('ul.rb-sidelinks > li > a') ?? [])];
    expect(links.map(textOf)).toEqual([
      'Information to applicants',
      'How to apply',
      'FAQ',
      'Raise a query',
    ]);
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      HELP.information,
      HELP.howToApply,
      HELP.faq,
      HELP.query,
    ]);

    // A rule that the profile cannot decide.
    const unknown = markup(
      <SideColumn
        lang="en"
        eligibility={[{ rule: 'Domicile', result: 'unknown', value: 'Not in the profile' }]}
        help={HELP}
      />,
    );
    expect(textOf(unknown.querySelector('td .rb-badge.rb-badge-info'))).toBe(
      'Checked in the application form',
    );

    // No rows: no table and no Eligibility check; the Help card stays.
    const none = markup(<SideColumn lang="en" eligibility={[]} help={HELP} />);
    expect(none.querySelectorAll('table')).toHaveLength(0);
    expect(textOf(none)).not.toContain('Eligibility check');
    expect(textOf(none.querySelector('h2'))).toBe('Help');

    // The step card comes before the side column in the DOM.
    const layout = markup(
      <WorkspaceLayout side={<div id="side" />}>
        <section id="card" />
      </WorkspaceLayout>,
    );
    const root = layout.firstElementChild;
    expect(root?.className).toBe('rb-workspace');
    expect([...(root?.children ?? [])].map((child) => child.className)).toEqual([
      'rb-workspace-main',
      'rb-workspace-side',
    ]);
    const card = layout.querySelector('#card');
    const side = layout.querySelector('#side');
    expect(card).not.toBeNull();
    expect(side).not.toBeNull();
    if (card !== null && side !== null) {
      expect(card.compareDocumentPosition(side) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('TC-R1-58-34 (fixture) the 9 labels of layout-a are the longest Bengali field labels', () => {
    const values: Readonly<Record<string, string>> = bn;
    // A label that has the optional mark in its text is not used: the field adds the mark, and the
    // label would show it 2 times. The longest first; for the same length, the key in alphabetical
    // order.
    const optional = values['field.optional'] ?? '(ঐচ্ছিক)';
    const longest = Object.keys(values)
      .filter(
        (key) =>
          key.startsWith('profile.field.') &&
          !R1_61_KEYS.includes(key) &&
          // R1-93: the label of the state of permanent residence is not a label of the fixture.
          !R1_93_KEYS.includes(key) &&
          // R1-142: the label of the OBC community also is not.
          !R1_142_KEYS.includes(key),
      )
      .filter((key) => !(values[key] ?? '').includes(optional))
      .sort((a, b) => (values[b]?.length ?? 0) - (values[a]?.length ?? 0) || a.localeCompare(b))
      .slice(0, 9);
    expect([...LONGEST_LABEL_KEYS].sort()).toEqual([...longest].sort());
  });
});

describe('EligibilityTable (R1-59)', () => {
  it('TC-R1-59-01 (table) EligibilityTable is the table of the card', () => {
    const host = markup(<EligibilityTable lang="en" rows={LA.eligibility} />);
    const root = host.firstElementChild;
    expect(root?.tagName).toBe('TABLE');
    expect(root?.className).toBe('rb-sidetable');
    expect([...host.querySelectorAll('thead th[scope="col"]')].map(textOf)).toEqual([
      'Rule',
      'Result',
    ]);
    const rows = [...host.querySelectorAll('tbody tr')];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelectorAll('th[scope="row"]')).toHaveLength(1);
      const cells = row.querySelectorAll('td');
      expect(cells).toHaveLength(1);
      const badge = cells[0]?.querySelector('.rb-badge');
      expect(badge).not.toBeNull();
      expect(badge?.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(1);
    }
    expect(host.querySelector('section')).toBeNull();
    expect(host.querySelector('h2')).toBeNull();

    expect(renderToStaticMarkup(<EligibilityTable lang="en" rows={[]} />)).toBe('');

    const card = markup(<EligibilityCard lang="en" rows={LA.eligibility} />);
    expect(card.querySelector('table')?.outerHTML).toBe(host.innerHTML);
  });
});
