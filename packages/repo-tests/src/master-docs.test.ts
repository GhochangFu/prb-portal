// R1-107 (TC-R1-107-65): the README tells the operator about the master data in the console: the
// pages, the 7 routes with their permission and audit action, the migration, the error codes, and
// the order "export, change, load". The loader section keeps its 12 codes.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');

// The cells of a Markdown table row, without the outer bars and spaces.
function cellsOf(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function rowsOf(text: string): string[][] {
  return text
    .split('\n')
    .filter((line) => line.trim().startsWith('|'))
    .map(cellsOf);
}

// The text of the section with the heading, up to the next heading of the same level or higher.
function sectionOf(heading: string): string {
  const start = README.indexOf(`\n${heading}\n`);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const level = heading.indexOf(' ');
  const body = README.slice(start + heading.length + 1);
  const next = Array.from(body.matchAll(/\n(#+) /g)).find(
    (match) => (match[1] ?? '').length <= level,
  );
  return next === undefined ? body : body.slice(0, next.index);
}

// The text on 1 line: a sentence can go over a line end.
const flat = (text: string): string => text.replace(/\s+/g, ' ');

const ROUTES = [
  ['GET /admin/v1/master-data/export', 'master.read', 'master.export'],
  ['GET /admin/v1/master-data/:list', 'master.read', 'master.list_read'],
  ['GET /admin/v1/master-data/:list/:code', 'master.read', 'master.read'],
  ['POST /admin/v1/master-data/:list', 'master.manage', 'master.add'],
  ['POST /admin/v1/master-data/:list/:code/names', 'master.manage', 'master.rename'],
  ['POST /admin/v1/master-data/:list/:code/active', 'master.manage', 'master.set_active'],
  ['POST /admin/v1/master-data/police-stations/:code/unit', 'master.manage', 'master.set_unit'],
] as const;

describe('the README of the master data in the console', () => {
  it('TC-R1-107-65 the section names the pages, the 7 routes, the 2 permissions, the audit actions, the migration and the error codes', () => {
    const section = sectionOf('## Master data in the console');
    expect(section).toContain('`/master-data`');
    expect(sectionOf('## The admin console')).toContain('`/master-data`');

    // 1 table row for each route: the route, its permission and its audit action.
    const routes = rowsOf(section).filter((cells) => /^`(GET|POST) /.test(cells[0] ?? ''));
    expect(routes.map((cells) => cells[0])).toEqual(ROUTES.map(([route]) => `\`${route}\``));
    for (const [index, [route, permission, action]] of ROUTES.entries()) {
      expect(routes[index]?.[1], route).toBe(`\`${permission}\``);
      expect(routes[index], route).toContain(`\`${action}\``);
    }

    // The number of the migration can change at a merge: the name comes from the folder.
    const files = readdirSync(join(repoRoot, 'packages/db/migrations/central')).filter((name) =>
      /_master_manage\.sql$/.test(name),
    );
    expect(files).toHaveLength(1);
    expect(section).toContain(`\`${(files[0] ?? '').replace(/\.sql$/, '')}\``);

    for (const code of [
      'master_not_found',
      'master_duplicate',
      'master_changed',
      'no_change',
      'master_in_use',
      'master_wb_required',
      'masters_busy',
      'master_code_invalid',
      'master_name_invalid',
      'master_parent_unknown',
      'master_commissionerate_unknown',
      'master_commissionerate_inactive',
      'reason_required',
      'reason_too_long',
    ]) {
      expect(section, code).toContain(`\`${code}\``);
    }
  });

  it('TC-R1-107-65 the section tells the operator to export first and to update masters/v1.json for the drive check', () => {
    const section = flat(sectionOf('## Master data in the console'));
    for (const sentence of [
      'Export first, then change the file, then load.',
      'A load of an old file puts old names back, and it fails with `master_row_missing` when a row is not in the file.',
      'After a district or a subdivision is added in the console, update `masters/v1.json` from the export. The drive command `check` reads this file.',
      'On a new system, run `masters load` first.',
      'Some pages also read the options of a form. So 1 open of a page can write more than 1 event `master.list_read`.',
    ]) {
      expect(section, sentence).toContain(sentence);
    }
  });

  it('TC-R1-107-65 the roles section has the 2 permissions', () => {
    const rows = rowsOf(sectionOf('### Roles and permissions'));
    const rowOf = (first: string) => {
      const found = rows.filter((cells) => cells[0] === `\`${first}\``);
      expect(found, first).toHaveLength(1);
      return found[0] ?? [];
    };
    expect(rowOf('master.read')[2]).toBe('`super_admin`, `prb_admin`');
    expect(rowOf('master.manage')[2]).toBe('`super_admin`');
    expect(rowOf('prb_admin')[1]).toContain('`master.read`');
    expect(rowOf('prb_admin')[1]).not.toContain('`master.manage`');
  });

  it('TC-R1-107-65 the loader section keeps its 12 codes and names the login that it needs', () => {
    const loader = sectionOf('### The masters loader');
    const codes = rowsOf(loader)
      .map((cells) => /^`([a-z_]+)`$/.exec(cells[0] ?? '')?.[1])
      .filter((code) => code !== undefined);
    expect(codes).toEqual([
      'reason_required',
      'master_file_invalid',
      'master_code_invalid',
      'master_name_invalid',
      'master_duplicate',
      'master_parent_unknown',
      'master_row_missing',
      'master_parent_changed',
      'master_wb_required',
      'master_commissionerate_unknown',
      'master_commissionerate_inactive',
      'master_load_failed',
    ]);
    expect(flat(loader)).toContain('The loader refuses a login that is not the migration login');
  });
});
