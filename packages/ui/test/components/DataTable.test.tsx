// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DataTable, isNew, NewMark } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

describe('DataTable', () => {
  it('TC-R1-38-63 (a) a focusable region named by the caption, a caption, column headers', () => {
    const steps = ['Registered', 'Form', 'Photo', 'Preview', 'Paid', 'Submitted', 'Locked'];
    const host = markup(
      <DataTable
        caption="Applications by step"
        columns={[
          { key: 'step', label: 'Step' },
          { key: 'count', label: 'Applications', numeric: true },
        ]}
        rows={steps.map((step, i) => ({ step, count: String(1000 - i * 100) }))}
      />,
    );
    const wrap = host.querySelector('div.rb-table-wrap');
    expect(wrap?.getAttribute('role')).toBe('region');
    expect(wrap?.getAttribute('tabindex')).toBe('0');
    expect(wrap?.getAttribute('aria-label')).toBe('Applications by step');
    const table = wrap?.querySelector('table.rb-table');
    expect(textOf(table?.querySelector('caption'))).toBe('Applications by step');
    const ths = [...(table?.querySelectorAll('thead th') ?? [])];
    expect(ths.map((th) => [th.getAttribute('scope'), textOf(th)])).toEqual([
      ['col', 'Step'],
      ['col', 'Applications'],
    ]);
    expect(table?.querySelectorAll('tbody tr')).toHaveLength(7);
    // No role attributes without stackOnPhone.
    expect(table?.hasAttribute('role')).toBe(false);
    expect(table?.querySelector('[role]')).toBeNull();
    expect(table?.querySelector('[data-label]')).toBeNull();
    // A numeric column is right-aligned.
    expect(ths[1]?.classList.contains('rb-num')).toBe(true);
    expect(table?.querySelector('tbody td:nth-child(2)')?.classList.contains('rb-num')).toBe(true);
  });

  it('TC-R1-38-63 (b) stackOnPhone keeps the table semantics with role attributes', () => {
    const columns = [
      { key: 'post', label: 'Post' },
      { key: 'stage', label: 'Stage' },
      { key: 'when', label: 'Date and time' },
      { key: 'venue', label: 'Venue' },
      { key: 'card', label: 'Admit card' },
    ];
    const host = markup(
      <DataTable
        caption="Admit cards"
        stackOnPhone
        columns={columns}
        rows={[
          {
            post: 'Sub-Inspector (Unarmed Branch), 2025',
            stage: 'Physical Measurement Test (PMT) and Physical Efficiency Test (PET)',
            when: '12 Feb 2027, 6:00 am',
            venue: 'Barrackpore Police Lines',
            card: <a href="/admit/1.pdf">Download (PDF, 180 KB)</a>,
          },
        ]}
      />,
    );
    const table = host.querySelector('table');
    expect(table?.getAttribute('class')).toBe('rb-table rb-table-stack');
    expect(table?.getAttribute('role')).toBe('table');
    for (const group of host.querySelectorAll('thead, tbody')) {
      expect(group.getAttribute('role')).toBe('rowgroup');
    }
    for (const tr of host.querySelectorAll('tr')) expect(tr.getAttribute('role')).toBe('row');
    for (const th of host.querySelectorAll('th')) {
      expect(th.getAttribute('role')).toBe('columnheader');
      expect(th.getAttribute('scope')).toBe('col');
    }
    const tds = [...host.querySelectorAll('td')];
    expect(tds).toHaveLength(5);
    for (const td of tds) expect(td.getAttribute('role')).toBe('cell');
    expect(tds.map((td) => td.getAttribute('data-label'))).toEqual(columns.map((c) => c.label));
    expect(tds[3]?.outerHTML).toBe(
      '<td role="cell" data-label="Venue">Barrackpore Police Lines</td>',
    );
  });

  it('TC-R1-38-63 (c) New after the title of a notice less than 7 days old', () => {
    const now = new Date('2026-12-08T06:30:00Z');
    const fresh = new Date(now.getTime() - (7 * DAY - MINUTE));
    const old = new Date(now.getTime() - 7 * DAY);
    expect(isNew(fresh, now)).toBe(true);
    expect(isNew(old, now)).toBe(false);
    const notices = [
      { title: 'Corrigendum: last date for fee payment extended', publishedAt: fresh },
      { title: 'Advertisement: recruitment of Constables, 2026', publishedAt: old },
    ];
    const host = markup(
      <DataTable
        caption="Latest notices"
        columns={[{ key: 'notice', label: 'Notice' }]}
        rows={notices.map((n) => ({
          notice: (
            <>
              {n.title}
              {isNew(n.publishedAt, now) ? <NewMark /> : null}
            </>
          ),
        }))}
      />,
    );
    const cells = [...host.querySelectorAll('tbody td')];
    expect(cells[0]?.innerHTML).toBe(
      'Corrigendum: last date for fee payment extended<span class="rb-new">New</span>',
    );
    expect(cells[1]?.querySelector('.rb-new')).toBeNull();
    expect(textOf(cells[1])).not.toContain('New');
    expect(markup(<NewMark lang="bn" />).innerHTML).toBe('<span class="rb-new">নতুন</span>');
  });

  it('TC-R1-38-63 (fixture) the data-table and data-table-stack fixtures', () => {
    const plain = markup(contentFixtures['data-table']?.render(fixtureQuery()) ?? null);
    expect(plain.querySelector('.rb-table-wrap[role="region"][tabindex="0"]')).not.toBeNull();
    const stack = markup(contentFixtures['data-table-stack']?.render(fixtureQuery()) ?? null);
    expect([...stack.querySelectorAll('th')].map((th) => textOf(th))).toEqual([
      'Post',
      'Stage',
      'Date and time',
      'Venue',
      'Admit card',
    ]);
    expect(stack.querySelector('table.rb-table-stack[role="table"]')).not.toBeNull();
    expect(textOf(stack.querySelector('td[data-label="Venue"]'))).toBe('Barrackpore Police Lines');
  });
});
