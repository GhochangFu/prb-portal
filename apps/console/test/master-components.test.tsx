// The components of the master data pages (R1-107 Task 8), rendered on the server with no browser:
// the filter form, the change forms (the errors of the act route, with no JavaScript), the use of a
// row, the notice and the export link.
import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MasterActiveForm } from '../components/master-data/MasterActiveForm.js';
import { MasterAddForm } from '../components/master-data/MasterAddForm.js';
import { MasterExportLink } from '../components/master-data/MasterExportLink.js';
import { MasterFilterForm } from '../components/master-data/MasterFilterForm.js';
import { MasterNamesForm } from '../components/master-data/MasterNamesForm.js';
import { MasterNotice } from '../components/master-data/MasterNotice.js';
import { MasterUnitForm } from '../components/master-data/MasterUnitForm.js';
import { MasterUse } from '../components/master-data/MasterUse.js';
import {
  masterOptionsOf,
  type AddValues,
  type MasterDetailAnswer,
  type MasterRow,
} from '../lib/master-view.js';

const VERSION = '2026-12-23T10:00:00.123456Z';
const NO_QUERY = { q: '', parent: '', active: '', cursor: '' } as const;
const EMPTY: AddValues = { code: '', parent: '', unit: '', nameEn: '', nameBn: '' };

function row(more: Partial<MasterRow> = {}): MasterRow {
  return {
    list: 'subdivisions',
    code: 'TS11',
    nameEn: 'Asansol <Sadar>',
    nameBn: 'আসানসোল সদর',
    active: true,
    version: VERSION,
    parent: { code: 'TD1', nameEn: 'Paschim Bardhaman' },
    district: null,
    commissionerate: null,
    ...more,
  };
}
const STATION = row({
  list: 'police-stations',
  code: 'TP111',
  parent: { code: 'TS11', nameEn: 'Asansol Sadar' },
  district: { code: 'TD1', nameEn: 'Paschim Bardhaman' },
  commissionerate: { code: '17', nameEn: 'Seventeen' },
});
const PARENTS = masterOptionsOf([row(), row({ code: 'TS19', nameEn: 'Closed', active: false })]);
const UNITS = masterOptionsOf([
  row({ list: 'commissionerates', code: '17', nameEn: 'Seventeen', parent: null }),
]);

const USE: MasterDetailAnswer['use'] = {
  profiles: 2,
  residents: null,
  subdivisions: null,
  policeStations: { total: 3, active: 2 },
  driveVersions: [
    { driveCode: 'efr_test', version: 1, state: 'published' },
    { driveCode: 'efr_test', version: 2, state: 'recorded' },
  ],
};

const html = (element: ReactElement): string => renderToStaticMarkup(element);
const plain = (text: string): string => text.replace(/<[^>]*>/g, '');

// The texts of the elements that match the pattern (the tags inside are removed).
function texts(source: string, pattern: RegExp): string[] {
  return Array.from(source.matchAll(pattern), (match) => plain(match[1] ?? ''));
}
const labels = (source: string): string[] =>
  texts(source, /<label[^>]*>(.*?)<\/label>/g).map((text) =>
    text.replace(/\*$/, '').replace(' (optional)', ''),
  );
const options = (source: string, name: string): string[] =>
  texts(
    Array.from(source.matchAll(/<select[^>]*>.*?<\/select>/g), (match) => match[0]).find((select) =>
      select.slice(0, select.indexOf('>')).includes(` name="${name}"`),
    ) ?? '',
    /<option[^>]*>(.*?)<\/option>/g,
  );
// The names and the values of the hidden fields.
function hidden(source: string): Record<string, string> {
  return Object.fromEntries(
    Array.from(source.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g), (match) => [
      match[1] ?? '',
      match[2] ?? '',
    ]),
  );
}
// The first tag with the attribute name="…".
const control = (source: string, name: string): string =>
  Array.from(source.matchAll(/<(?:input|textarea|select)[^>]*>/g), (match) => match[0]).find(
    (tag) => tag.includes(` name="${name}"`),
  ) ?? '';

// Each control of a form that is not hidden has a label, and no id is there 2 times.
function expectLabelled(source: string): void {
  const ids = Array.from(source.matchAll(/ id="([^"]+)"/g), (match) => match[1]);
  expect(new Set(ids).size).toBe(ids.length);
  const controls = Array.from(
    source.matchAll(/<(?:input|textarea|select)(?![^>]*type="hidden")[^>]*>/g),
    (match) => / id="([^"]+)"/.exec(match[0])?.[1] ?? 'no id',
  );
  expect(controls.length).toBeGreaterThan(0);
  for (const id of controls) expect(source, id).toContain(`for="${id}"`);
}

describe('the components of the master data pages', () => {
  it('TC-R1-107-59 (components) the filter form is a GET form with the filters of the list', () => {
    const form = html(
      <MasterFilterForm
        list="police-stations"
        query={{ ...NO_QUERY, q: 'zp', parent: 'TS19', active: 'false' }}
        parents={PARENTS}
      />,
    );
    expect(form).toContain('method="get"');
    expect(form).toContain('action="/master-data/police-stations#results"');
    expect(labels(form)).toEqual(['Search text', 'Subdivision', 'Status']);
    expectLabelled(form);
    expect(control(form, 'q')).toContain('value="zp"');
    expect(options(form, 'parent')).toEqual([
      'All',
      'Asansol &lt;Sadar&gt; (TS11)',
      'Closed (TS19) (inactive)',
    ]);
    expect(form).toContain('<option value="TS19" selected="">');
    expect(options(form, 'active')).toEqual(['All', 'Active', 'Inactive']);
    expect(form).toContain('<option value="false" selected="">');
    expect(form).toContain('href="/master-data/police-stations"');

    // A list with no parent has no parent filter; a parent list of more than 100 rows is a code.
    expect(
      labels(html(<MasterFilterForm list="states" query={NO_QUERY} parents={null} />)),
    ).toEqual(['Search text', 'Status']);
    const coded = html(<MasterFilterForm list="subdivisions" query={NO_QUERY} parents={null} />);
    expect(labels(coded)).toEqual(['Search text', 'District code', 'Status']);
    expect(control(coded, 'parent')).toMatch(/^<input/);
  });

  it('TC-R1-107-59 (components) the add form has the fields of the list, the typed values and the server errors', () => {
    const form = html(
      <MasterAddForm
        list="police-stations"
        url="/master-data/police-stations/act"
        token="T"
        parents={PARENTS}
        units={UNITS}
        values={{ ...EMPTY, code: 'tp1', parent: 'TS11', unit: '17', nameEn: 'East' }}
        serverErrors={[
          { field: 'code', error: 'master_code_invalid' },
          { field: 'nameBn', error: 'name_bn_invalid' },
        ]}
      />,
    );
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/master-data/police-stations/act"');
    expect(form).toContain('noValidate=""');
    expect(hidden(form)).toEqual({ token: 'T' });
    expect(labels(form)).toEqual([
      'Code',
      'Subdivision',
      'Commissionerate',
      'English name',
      'Bengali name',
      'Reason for the change',
    ]);
    expectLabelled(form);
    expect(control(form, 'code')).toContain('value="tp1"');
    expect(control(form, 'nameEn')).toContain('value="East"');
    expect(control(form, 'nameBn')).toContain('lang="bn"');
    expect(options(form, 'parent')).toEqual([
      'Select a subdivision',
      'Asansol &lt;Sadar&gt; (TS11)',
      'Closed (TS19) (inactive)',
    ]);
    expect(form).toContain('<option value="TS11" selected="">');
    expect(options(form, 'unit')).toEqual(['None', 'Seventeen (17)']);
    // The summary links to the 2 bad fields; each has its error text.
    const links = Array.from(form.matchAll(/<a href="#([^"]+)">(.*?)<\/a>/g), (m) => [m[1], m[2]]);
    expect(links.map((link) => link[1])).toEqual([
      'Enter a code in the form of this list',
      'Enter the Bengali name, with 1 to 100 characters',
    ]);
    for (const [index, name] of ['code', 'nameBn'].entries()) {
      const tag = control(form, name);
      expect(tag).toContain(`id="${links[index]?.[0] ?? ''}"`);
      expect(tag).toContain('aria-invalid="true"');
    }
    for (const name of ['nameEn', 'reason', 'parent', 'unit']) {
      expect(control(form, name), name).not.toContain('aria-invalid');
    }

    // A state has no parent and no commissionerate; a long list is a field for the code.
    const add = (list: 'states' | 'police-stations'): string =>
      html(
        <MasterAddForm
          list={list}
          url="/x"
          token="T"
          parents={null}
          units={null}
          values={EMPTY}
          serverErrors={[]}
        />,
      );
    expect(labels(add('states'))).toEqual([
      'Code',
      'English name',
      'Bengali name',
      'Reason for the change',
    ]);
    expect(labels(add('police-stations'))).toEqual([
      'Code',
      'Subdivision code',
      'Commissionerate code',
      'English name',
      'Bengali name',
      'Reason for the change',
    ]);
    expect(add('states')).not.toContain('rb-errsum');
  });

  it('TC-R1-107-59 (components) the forms of a row carry the token, the action and the version', () => {
    const names = html(
      <MasterNamesForm
        row={row()}
        url="/u/act"
        token="N"
        serverErrors={[{ field: 'reason', error: 'reason_required' }]}
      />,
    );
    expect(hidden(names)).toEqual({ token: 'N', action: 'names', version: VERSION });
    expect(labels(names)).toEqual(['English name', 'Bengali name', 'Reason for the change']);
    expect(control(names, 'nameEn')).toContain('value="Asansol &lt;Sadar&gt;"');
    expect(control(names, 'nameBn')).toContain('value="আসানসোল সদর"');
    expect(control(names, 'nameBn')).toContain('lang="bn"');
    expect(control(names, 'reason')).toContain('aria-invalid="true"');
    expect(texts(names, /<p class="rb-error-msg"[^>]*>(.*?)<\/p>/g)).toEqual(['Enter the reason']);

    const unit = html(
      <MasterUnitForm row={STATION} units={UNITS} url="/u/act" token="U" serverErrors={[]} />,
    );
    expect(hidden(unit)).toEqual({ token: 'U', action: 'unit', version: VERSION });
    expect(labels(unit)).toEqual(['Commissionerate', 'Reason for the change']);
    expect(unit).toContain('<option value="17" selected="">');

    const off = html(<MasterActiveForm row={row()} url="/u/act" token="A" serverErrors={[]} />);
    expect(hidden(off)).toEqual({
      token: 'A',
      action: 'active',
      active: 'false',
      version: VERSION,
    });
    expect(texts(off, /<button[^>]*>(.*?)<\/button>/g)).toEqual(['Make inactive']);
    const on = html(
      <MasterActiveForm
        row={row({ active: false })}
        url="/u/act"
        token="A"
        serverErrors={[{ field: 'active', error: 'master_in_use' }]}
      />,
    );
    expect(hidden(on)).toMatchObject({ active: 'true' });
    expect(texts(on, /<button[^>]*>(.*?)<\/button>/g)).toEqual(['Make active again']);
    // The error of the page itself: the link of the summary goes to an element of the form.
    const target = /<a href="#([^"]+)">/.exec(on)?.[1] ?? '';
    expect(on).toContain(`id="${target}"`);

    // The forms of 1 page have different ids.
    expectLabelled(names + unit);
    expectLabelled(off);
  });

  it('TC-R1-107-59 (components) the use of a row: the counts, the drive versions and "does not apply"', () => {
    const area = html(<MasterUse use={USE} />);
    for (const text of [
      'Profiles that name this row: 2',
      '3 police stations, 2 active',
      'efr_test version 1, published',
      'efr_test version 2, recorded',
    ]) {
      expect(plain(area.replace(/<\/(?:li|p|h\d)>/g, '\n')).split('\n')).toContain(text);
    }
    expect(area).not.toContain('state of residence');

    const state = plain(
      html(
        <MasterUse
          use={{ ...USE, profiles: 3, residents: 2, policeStations: null, driveVersions: null }}
        />,
      ),
    );
    expect(state).toContain('Candidates whose state of residence is this state: 2');
    expect(state).toContain(
      'A candidate whose state of residence is this state cannot save an address while the state is inactive.',
    );
    expect(state).not.toContain('police station');

    const commissionerate = plain(
      html(
        <MasterUse
          use={{
            ...USE,
            profiles: null,
            policeStations: { total: 1, active: 1 },
            driveVersions: null,
          }}
        />,
      ),
    );
    expect(commissionerate).toContain('Profiles that name this row: Does not apply');
    expect(commissionerate).toContain('1 police station, 1 active');

    const district = plain(
      html(
        <MasterUse use={{ ...USE, subdivisions: { total: 1, active: 0 }, driveVersions: [] }} />,
      ),
    );
    expect(district).toContain('1 subdivision, 0 active');
    expect(district).toContain('No drive version names this row.');
  });

  it('TC-R1-107-59 (components) the notice can take the focus, and the export link is a plain link', () => {
    const changed = html(<MasterNotice notice="changed" />);
    expect(changed).toContain('role="status"');
    expect(changed).toContain('tabindex="-1"');
    expect(changed).toContain('rb-notice-warning');
    expect(html(<MasterNotice notice="added" />)).toContain('rb-notice-success');
    expect(html(<MasterNotice notice="export-failed" />)).toContain('rb-notice-danger');
    const link = html(<MasterExportLink />);
    expect(link).toContain('href="/master-data/export"');
    expect(plain(link)).toBe('Download the file of the loader (JSON)');
  });
});
