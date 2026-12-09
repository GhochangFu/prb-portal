// R1-12 (TC-R1-12-88): the README gives the JSON format of the masters file, and the example in
// it is a file that the loader accepts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMastersFile, type MasterFileRow, type MasterLists } from '@prb/profile';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const README = readFileSync(join(repoRoot, 'README.md'), 'utf8');
const M0 = readFileSync(join(repoRoot, 'packages/profile/test/fixtures/masters-test.json'), 'utf8');

interface Heading {
  level: number;
  title: string;
  line: number;
}

// The headings of a Markdown text. A line inside a code block is no heading.
function headingsOf(lines: readonly string[]): Heading[] {
  const found: Heading[] = [];
  let fenced = false;
  lines.forEach((text, line) => {
    if (/^\s*```/.test(text)) fenced = !fenced;
    const match = /^(#{1,6}) (.*)$/.exec(text);
    if (!fenced && match?.[1] !== undefined && match[2] !== undefined) {
      found.push({ level: match[1].length, title: match[2], line });
    }
  });
  return found;
}

// The lines under the heading at index `from`, up to the next heading for which `stop` is true.
function sectionOf(
  lines: readonly string[],
  headings: readonly Heading[],
  from: number,
  stop: (heading: Heading) => boolean,
): string {
  const start = headings[from]?.line ?? lines.length;
  const next = headings.slice(from + 1).find(stop);
  return lines.slice(start + 1, next?.line ?? lines.length).join('\n');
}

const LINES = README.split('\n');
const HEADINGS = headingsOf(LINES);
const LOADER_INDEX = HEADINGS.findIndex((h) => h.level === 3 && h.title === 'The masters loader');
const LOADER = sectionOf(LINES, HEADINGS, LOADER_INDEX, (h) => h.level <= 3);
const LOADER_END = HEADINGS.slice(LOADER_INDEX + 1).find((h) => h.level <= 3)?.line ?? LINES.length;
const FILE_HEADINGS = HEADINGS.filter(
  (h, index) =>
    index > LOADER_INDEX && h.line < LOADER_END && h.level === 4 && h.title === 'The masters file',
);
const FILE_INDEX = HEADINGS.findIndex((h) => FILE_HEADINGS[0] === h);
const FILE_SECTION = sectionOf(LINES, HEADINGS, FILE_INDEX, () => true);

const LISTS = [
  ['states', 'state'],
  ['commissionerates', 'commissionerate'],
  ['districts', 'district'],
  ['subdivisions', 'subdivision'],
  ['policeStations', 'police_station'],
] as const satisfies readonly (readonly [string, keyof MasterLists])[];

describe('the README of the masters file', () => {
  it('TC-R1-12-88 the README gives the JSON format of the masters file', () => {
    expect(LOADER_INDEX).toBeGreaterThanOrEqual(0);
    expect(FILE_HEADINGS).toHaveLength(1);
    for (const text of [
      '`states`',
      '`commissionerates`',
      '`districts`',
      '`subdivisions`',
      '`policeStations`',
      '`code`',
      '`nameEn`',
      '`nameBn`',
      '`active`',
      '`districtCode`',
      '`subdivisionCode`',
      '`commissionerateCode`',
      '`^IN-[A-Z0-9]{2}$`',
      'ISO 3166-2:IN',
      '`^[A-Z0-9]{1,16}$`',
      '`"17"`',
      '`IN-WB`',
      '`master_wb_required`',
      '`master_row_missing`',
      '`"active": false`',
    ]) {
      expect(FILE_SECTION, text).toContain(text);
    }
    expect(FILE_SECTION).not.toContain('`WB`');

    const blocks = [...FILE_SECTION.matchAll(/```json\n([\s\S]*?)```/g)];
    expect(blocks).toHaveLength(1);
    expect(FILE_SECTION.match(/```json/g)).toHaveLength(1);
    const example = parseMastersFile(blocks[0]?.[1] ?? '');
    const full = parseMastersFile(M0);
    for (const [, key] of LISTS) {
      expect(example[key].length, key).toBeGreaterThanOrEqual(1);
      for (const row of example[key]) {
        const same = full[key].find((candidate: MasterFileRow) => candidate.code === row.code);
        expect(row, `${key} ${row.code}`).toStrictEqual(same);
      }
    }
    expect(example.police_station.some((row) => row.commissionerate !== null)).toBe(true);
  });

  it('TC-R1-12-88 the error table of the loader has the 12 codes', () => {
    const rows = LOADER.split('\n').filter((line) => /^\| `[a-z_]+` +\|/.test(line));
    const codes = rows.map((row) => /^\| `([a-z_]+)`/.exec(row)?.[1]);
    expect(codes).toContain('master_file_invalid');
    for (const code of [
      'reason_required',
      'master_file_invalid',
      'master_code_invalid',
      'master_name_invalid',
      'master_duplicate',
      'master_parent_unknown',
      'master_row_missing',
      'master_parent_changed',
      'master_load_failed',
      'master_wb_required',
      'master_commissionerate_unknown',
      'master_commissionerate_inactive',
    ]) {
      expect(codes, code).toContain(code);
    }
    const codeRow = rows.find((row) => row.startsWith('| `master_code_invalid`')) ?? '';
    expect(codeRow).toContain('`^IN-[A-Z0-9]{2}$`');
    expect(codeRow).toContain('`^[A-Z0-9]{1,16}$`');
  });
});
