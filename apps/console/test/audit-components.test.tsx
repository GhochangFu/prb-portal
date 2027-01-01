// The components of the audit log list page (R1-28 Task 10), rendered on the server with no
// browser: the filter form (labels, order, values) and the event table (no value is used as HTML).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AuditChainTable } from '../components/audit/AuditChainTable.js';
import { AuditEventTable } from '../components/audit/AuditEventTable.js';
import { AuditFilterForm } from '../components/audit/AuditFilterForm.js';
import { AuditValueTable } from '../components/audit/AuditValueTable.js';
import type { AuditChainAnswer, AuditItem } from '../lib/admin-api.server.js';
import { valueRows, type AuditFormValues } from '../lib/audit-view.js';

const VALUES: AuditFormValues = {
  db: 'kpsi26',
  fromIst: '2026-12-08T11:30',
  toIst: '2026-12-08T15:30',
  actorId: 'a-1',
  actorRole: 'candidate',
  action: 'application.draft_saved',
  objectType: 'application',
  objectId: 'A-0001',
  source: 'event',
};

const ITEM: AuditItem = {
  id: '102',
  database: 'central',
  recordedAt: '2026-12-08T08:00:00.000Z',
  actorId: null,
  actorRole: 'anonymous',
  action: '<img src=x onerror=1>',
  objectType: null,
  objectId: null,
  ip: null,
  device: null,
  reason: 'ভুল তথ্য সংশোধন',
  orderNo: null,
  requestId: null,
  linked: true,
};

// The label texts of the form, in the order of the HTML.
function labels(html: string): string[] {
  return Array.from(html.matchAll(/<label[^>]*>(.*?)<\/label>/g), (match) =>
    (match[1] ?? '').replace(/<[^>]*>/g, ''),
  );
}

describe('the components of the audit log list', () => {
  it('R1-28 support: the filter form has a label for each field, in the order of the notes, and keeps the values', () => {
    const html = renderToStaticMarkup(
      <AuditFilterForm values={VALUES} databases={['central', 'kpsi26', 'wbpc26']} errors={[]} />,
    );
    expect(labels(html)).toEqual([
      'Database',
      'From (IST)',
      'To (IST)',
      'Actor ID',
      'Actor role',
      'Action',
      'Object type',
      'Object ID',
      'Source',
    ]);
    expect(html).toContain('method="get"');
    expect(html).toContain('action="/audit-log"');
    // Each label names its field.
    for (const [id, name] of [
      ['db', 'db'],
      ['fromIst', 'fromIst'],
      ['toIst', 'toIst'],
      ['actorId', 'actorId'],
      ['actorRole', 'actorRole'],
      ['action', 'action'],
      ['objectType', 'objectType'],
      ['objectId', 'objectId'],
      ['source', 'source'],
    ]) {
      expect(html).toContain(`for="${String(id)}"`);
      expect(html).toMatch(new RegExp(`id="${String(id)}"[^>]*name="${String(name)}"`));
    }
    expect(html).toMatch(/type="datetime-local"[^>]*value="2026-12-08T11:30"/);
    expect(html).toMatch(/value="2026-12-08T15:30"/);
    expect(html).toContain('value="A-0001"');
    expect(html).toContain('<option value="kpsi26" selected="">kpsi26</option>');
    expect(html).toContain('<option value="central">Central</option>');
    expect(html).toContain('<option value="candidate" selected="">Candidate</option>');
    expect(html).toContain('<option value="">Any role</option>');
    expect(html).toContain('<option value="change">Database changes</option>');
    expect(html).toContain('For database changes: Action is the operation');
    expect(html).toContain('Apply filters');
    expect(html).toMatch(/<a[^>]*href="\/audit-log"[^>]*>Clear filters<\/a>/);
    expect(html).toMatch(/<a[^>]*href="\/audit-log\/chains"[^>]*>Chain status<\/a>/);
    expect(html).not.toContain('Export CSV');

    const withError = renderToStaticMarkup(
      <AuditFilterForm
        values={{ ...VALUES, objectType: '' }}
        databases={['central']}
        errors={[{ field: 'objectType', message: 'Enter an object type with the object ID.' }]}
      />,
    );
    expect(withError).toContain('aria-invalid="true"');
    expect(withError).toContain('Enter an object type with the object ID.');
    // A db that is not in the list still shows (the form of a bad answer).
    expect(withError).toContain('<option value="kpsi26" selected="">kpsi26</option>');
  });

  it('R1-28 support: the event table gives a text for a null value and uses no value as HTML', () => {
    const html = renderToStaticMarkup(
      <AuditEventTable items={[ITEM]} source="event" db="central" />,
    );
    expect(html).toContain('<caption>Audit events</caption>');
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=1&gt;');
    expect(html).toContain('8 Dec 2026, 13:30:00 IST');
    expect(html).toContain('No login');
    expect(html).toContain('None');
    expect(html).toContain('<span lang="bn">ভুল তথ্য সংশোধন</span>');
    expect(html).toContain('href="/audit-log/event?db=central&amp;id=102"');
    expect(html).toContain('View<span class="rb-sr"> event 102</span>');
    for (const head of [
      'Time',
      'Actor',
      'Role',
      'Action',
      'Object',
      'IP address',
      'Reason',
      'Details',
    ]) {
      expect(html).toMatch(new RegExp(`<th scope="col"[^>]*>${head}</th>`));
    }

    const change = renderToStaticMarkup(
      <AuditEventTable
        items={[
          {
            ...ITEM,
            id: '7',
            database: 'kpsi26',
            tableName: 'application',
            operation: 'UPDATE',
            rowKey: '{"application_id": "A-0001"}',
            dbUser: 'prb_app',
          },
        ]}
        source="change"
        db="kpsi26"
      />,
    );
    expect(change).toContain('<caption>Database changes</caption>');
    for (const head of [
      'Time',
      'Database user',
      'Actor',
      'Table',
      'Operation',
      'Row key',
      'Details',
    ]) {
      expect(change).toMatch(new RegExp(`<th scope="col"[^>]*>${head}</th>`));
    }
    expect(change).toContain('{&quot;application_id&quot;:&quot;A-0001&quot;}');
    expect(change).toContain('href="/audit-log/event?db=kpsi26&amp;id=7&amp;source=change"');
  });

  it('R1-28 gate: the link of a database change reads "View change <id>"', () => {
    const change = renderToStaticMarkup(
      <AuditEventTable
        items={[{ ...ITEM, id: '7', tableName: 'application', operation: 'UPDATE' }]}
        source="change"
        db="kpsi26"
      />,
    );
    expect(change).toContain('>View<span class="rb-sr"> change 7</span></a>');
    expect(change).not.toContain('View event');
  });

  it('R1-28 gate: the value table is named by the heading of the page, not 3 times the same text', () => {
    const html = renderToStaticMarkup(
      <AuditValueTable
        rows={valueRows('{"role":"a"}', '{"role":"b"}')}
        source="event"
        labelledBy="audit-values-heading"
      />,
    );
    expect(html).toContain('role="region"');
    expect(html).toContain('aria-labelledby="audit-values-heading"');
    expect(html).not.toContain('aria-label=');
    expect(html).not.toContain('Old and new values');
    expect(html).toMatch(/<caption class="rb-sr">[^<]+<\/caption>/);
  });

  it('R1-28 support: the value table has th scope="row" and shows a value as text', () => {
    const html = renderToStaticMarkup(
      <AuditValueTable
        rows={valueRows(
          '{"role":"<b>x</b>","name":null}',
          '{"role":"prb_admin","name":"শেখ রহমান"}',
        )}
        source="event"
        labelledBy="audit-values-heading"
      />,
    );
    for (const head of ['Field', 'Old value', 'New value', 'Changed']) {
      expect(html).toMatch(new RegExp(`<th scope="col"[^>]*>${head}</th>`));
    }
    expect(html).toMatch(/<th scope="row">name<\/th>/);
    expect(html).toMatch(/<th scope="row">role<\/th>/);
    expect(html).not.toContain('<b>');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toMatch(/lang="bn"[^>]*>শেখ রহমান</);
    expect(html).toContain('Yes');
    expect(html).not.toContain('dangerouslySetInnerHTML');

    const empty = renderToStaticMarkup(
      <AuditValueTable rows={[]} source="change" labelledBy="h" />,
    );
    expect(empty).not.toContain('<table');
    expect(empty).toContain('None');
  });

  it('R1-28 support: the chain table shows words for each status and "Not recorded" for the anchor', () => {
    const chain = (
      database: string,
      driveCode: string | null,
      table: string,
      lastCheck: AuditChainAnswer['chains'][number]['lastCheck'],
    ): AuditChainAnswer['chains'][number] => ({
      database,
      driveCode,
      table,
      lastAnchorAt: null,
      anchorState: 'not_recorded',
      lastRunStatus: null,
      lastCheck,
    });
    const check = {
      checkedAt: '2026-12-08T09:10:00.000Z',
      reason: null,
      checkedRows: null,
      lastSeq: null,
      firstBrokenSeq: null,
      firstCheckedSeq: null,
    };
    const html = renderToStaticMarkup(
      <AuditChainTable
        chains={[
          chain('prb_central', null, 'audit_event', { ...check, status: 'ok' }),
          chain('prb_drive_kpsi26', 'kpsi26', 'audit_change', {
            ...check,
            status: 'broken',
            reason: 'prev_hash_mismatch',
            firstBrokenSeq: '42',
          }),
          chain('prb_drive_wbpc26', 'wbpc26', 'audit_event', { ...check, status: 'unavailable' }),
          chain('prb_drive_wbpc26', 'wbpc26', 'audit_change', null),
          chain('prb_drive_old25', null, 'audit_event', {
            ...check,
            status: 'broken',
            reason: 'anchor_orphan',
          }),
        ]}
      />,
    );
    expect(html).toContain('<caption>Audit chains</caption>');
    for (const head of ['Database', 'Table', 'Last anchor', 'Last check', 'Result', 'Reason']) {
      expect(html).toMatch(new RegExp(`<th scope="col"[^>]*>${head}</th>`));
    }
    expect(html.match(/Not recorded/g)).toHaveLength(5);
    expect(html).toContain('Central');
    expect(html).toContain('kpsi26');
    expect(html).toContain('prb_drive_old25');
    expect(html).toContain('8 Dec 2026, 14:40:00 IST');
    expect(html).toContain('>OK<');
    expect(html).toContain('>Broken<');
    expect(html).toContain('>Not reachable<');
    expect(html).toContain('prev_hash_mismatch (first broken sequence 42)');
    expect(html).toContain('anchor_orphan');
    expect(html.match(/No data/g)).toHaveLength(3);
    expect(html).not.toMatch(/>ok<|>broken<|>unavailable</);
  });

  it('TC-R1-65-25 the last anchor cell shows the IST time, the late warning and "Not recorded"', () => {
    type Chain = AuditChainAnswer['chains'][number];
    const chain = (
      table: string,
      lastAnchorAt: string | null,
      anchorState: Chain['anchorState'],
      lastRunStatus: Chain['lastRunStatus'],
    ): Chain => ({
      database: 'prb_drive_kpsi26',
      driveCode: 'kpsi26',
      table,
      lastAnchorAt,
      anchorState,
      lastRunStatus,
      lastCheck: null,
    });
    const rowOf = (html: string, table: string): string => {
      const row = html.split('<tr').find((part) => part.includes(`>${table}<`));
      if (row === undefined) throw new Error(`no row ${table}`);
      return row;
    };
    const html = renderToStaticMarkup(
      <AuditChainTable
        chains={[
          chain('a', '2026-12-17T04:35:00.000Z', 'recent', 'anchored'),
          chain('b', '2026-12-17T04:35:00.000Z', 'stale', 'anchored'),
          chain('c', null, 'not_recorded', 'failed'),
          chain('d', '2026-12-16T18:29:59.999Z', 'recent', 'anchored'),
        ]}
      />,
    );
    const late = 'Late: no anchor for more than 2 hours';
    expect(rowOf(html, 'a')).toContain('17 Dec 2026, 10:05:00 IST');
    expect(rowOf(html, 'a')).not.toContain(late);
    expect(rowOf(html, 'b')).toContain('17 Dec 2026, 10:05:00 IST');
    expect(rowOf(html, 'b')).toContain(late);
    expect(rowOf(html, 'c')).toContain('Not recorded');
    expect(rowOf(html, 'd')).toContain('16 Dec 2026, 23:59:59 IST');
    expect(html.match(/Not recorded/g)).toHaveLength(1);
    expect(html.match(/Late: no anchor/g)).toHaveLength(1);
  });

  it('TC-R1-43-32 (table) a check that started above seq 1 shows the not-checked text', () => {
    const chain = (
      table: string,
      firstCheckedSeq: string | null,
    ): AuditChainAnswer['chains'][number] => ({
      database: 'prb_drive_kpsi26',
      driveCode: 'kpsi26',
      table,
      lastAnchorAt: null,
      anchorState: 'not_recorded',
      lastRunStatus: null,
      lastCheck: {
        checkedAt: '2026-12-17T04:00:00.000Z',
        status: 'ok',
        reason: null,
        checkedRows: '81',
        lastSeq: '170',
        firstBrokenSeq: null,
        firstCheckedSeq,
      },
    });
    const html = renderToStaticMarkup(
      <AuditChainTable
        chains={[
          chain('a', '90'),
          chain('b', '1'),
          chain('c', null),
          chain('d', '9007199254740993'),
        ]}
      />,
    );
    const row = (table: string): string =>
      html.split('<tr').find((part) => part.includes(`>${table}<`)) ?? '';
    expect(row('a')).toContain('Rows before seq 90 were not checked');
    expect(row('b')).not.toContain('were not checked');
    expect(row('c')).not.toContain('were not checked');
    expect(row('d')).toContain('Rows before seq 9007199254740993 were not checked');
    expect(html.match(/were not checked/g)).toHaveLength(2);
  });

  it('R1-28 CI: a long value is laid out with no kerning (a 256 KiB value took 69 s at 320 px)', () => {
    const html = renderToStaticMarkup(
      <AuditValueTable
        rows={valueRows('{"k":"a"}', '{"k":"শেখ"}')}
        source="event"
        labelledBy="h"
      />,
    );
    expect(html).toContain('<p class="audit-value">a</p>');
    expect(html).toMatch(/<p class="audit-value" lang="bn">/);
    const css = readFileSync(
      fileURLToPath(new URL('../components/audit/audit-value.css', import.meta.url)),
      'utf8',
    );
    const rule = /\.audit-value\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('font-kerning: none;');
  });

  it('R1-28 gate: the focus ring of the time fields is the ring of the design system', () => {
    const css = readFileSync(
      fileURLToPath(new URL('../components/audit/audit-form.css', import.meta.url)),
      'utf8',
    );
    const rule = /\.audit-time:focus-within\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toContain('outline: var(--focus-width) solid var(--focus-ring);');
    expect(rule).toContain('outline-offset: 2px;');
  });
});
