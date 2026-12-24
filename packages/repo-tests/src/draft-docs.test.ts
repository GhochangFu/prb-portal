// R1-108 (TC-R1-108-57): the README tells the operator about the configuration drafts: the pages,
// the 3 tables and their rights, the routes with their audit action, the 2 limits of a start, the
// error codes, what is not built yet, and the order of the migrations 0035 to 0037.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');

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

const HEADING = '## Configuration drafts in the console';

const ROUTES = [
  ['GET /admin/v1/drive-drafts', 'drive_config_draft.list_read'],
  ['GET /admin/v1/drive-drafts/:id', 'drive_config_draft.read'],
  ['GET /admin/v1/drive-drafts/:id/check', 'drive_config_draft.checked'],
  ['POST /admin/v1/drive-drafts', 'drive_config_draft.started'],
  ['POST /admin/v1/drive-drafts/:id/basic', 'drive_config_draft.saved'],
  ['POST /admin/v1/drive-drafts/:id/discard', 'drive_config_draft.discarded'],
] as const;

describe('the README of the configuration drafts', () => {
  it('TC-R1-108-57 (docs) the section names the pages, the 3 tables, their rights and the limits', () => {
    const section = flat(sectionOf(HEADING));
    expect(section).toContain('`/drives/config-drafts`');
    for (const page of ['', '/new', '/<id>', '/<id>/other-parts', '/<id>/discard']) {
      expect(sectionOf('### The pages of the console'), page).toContain(
        `| \`/drives/config-drafts${page}\` `,
      );
    }
    for (const table of ['', '_test_set', '_writer']) {
      expect(section, table).toContain(`\`drive_config_draft${table}\``);
    }
    for (const sentence of [
      'Only the login `prb_admin` has rights on the 3 tables.',
      'No login can delete a row.',
      'The database writes the writer rows',
      'At most 20 drafts can be open at the same time',
      '1 person can start at most 20 drafts in 24 hours',
      'The console does not record a version yet.',
    ]) {
      expect(section, sentence).toContain(sentence);
    }
  });

  it('TC-R1-108-57 (docs) the section has 1 row for each route, with its audit action, and the error codes', () => {
    const section = sectionOf(HEADING);
    const rows = section.split('\n').filter((line) => /^\| `(GET|POST) /.test(line));
    expect(rows).toHaveLength(ROUTES.length);
    for (const [index, [route, action]] of ROUTES.entries()) {
      expect(rows[index], route).toContain(`| \`${route}\` `);
      expect(rows[index], route).toContain(`\`${action}\``);
    }
    for (const code of [
      'config_draft_not_found',
      'config_draft_changed',
      'config_draft_closed',
      'config_draft_exists',
      'config_draft_open_limit',
      'config_draft_day_limit',
      'config_draft_code_invalid',
      'config_draft_invalid',
      'config_draft_too_large',
      'drive_exists',
      'version_not_found',
      'version_unreadable',
      'test_candidates_missing',
    ]) {
      expect(section, code).toContain(`\`${code}\``);
    }
  });

  it('TC-R1-108-57 (docs) the section gives the order of the migrations 0035, 0036 and 0037', () => {
    const section = flat(sectionOf(HEADING));
    expect(section).toContain('`0037_drive_config_draft`');
    expect(section).toMatch(/0035.*0036.*`migration_order`/);
  });
});
