// R1-106 (TC-R1-106-39): the README names the staff account pages of the console, says that the
// first password shows 1 time and that /staff/new needs JavaScript, and names the field
// firstPasswordExpiresAt in the API section (the reads and the 201 answer).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');

// The text of the section with the heading, up to the next heading of level 2.
function sectionOf(heading: string): string {
  const start = README.indexOf(`\n${heading}\n`);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const end = README.indexOf('\n## ', start + 1);
  return README.slice(start, end < 0 ? undefined : end);
}

// The list items of a section, each on 1 line.
function itemsOf(section: string): string[] {
  return section
    .split(/\n(?=- )|\n\n/)
    .filter((part) => part.startsWith('- '))
    .map((part) => part.replace(/\s+/g, ' '));
}

describe('the README of the staff account pages', () => {
  it('TC-R1-106-39 the README names the staff pages of the console and firstPasswordExpiresAt', () => {
    const section = sectionOf('## The admin console');
    // Each page has 1 row in the table of the pages.
    for (const page of ['/staff', '/staff/new', '/staff/<id>']) {
      const rows = section.split('\n').filter((line) => line.startsWith(`| \`${page}\` `));
      expect(rows, page).toHaveLength(1);
    }

    const items = itemsOf(section);
    const sentences = items.flatMap((item) => item.split(/(?<=\.)\s+/));
    expect(
      sentences.some((text) => text.includes('first password') && text.includes('1 time')),
      'a sentence with "first password" and "1 time"',
    ).toBe(true);
    // The item of the forms that need JavaScript.
    const forms = items.filter((item) => item.startsWith('- The sign-in, '));
    expect(forms).toHaveLength(1);
    expect(forms[0]).toContain('need JavaScript');
    expect(forms[0]).toContain('`/staff/new`');

    // The API section: the 2 reads and the 201 answer of the create.
    const api = itemsOf(sectionOf('## Staff accounts'));
    for (const route of ['- `GET /admin/v1/staff`', '- `POST /admin/v1/staff`']) {
      const item = api.filter((text) => text.startsWith(route));
      expect(item, route).toHaveLength(1);
      expect(item[0], route).toContain('firstPasswordExpiresAt');
    }
  });
});
