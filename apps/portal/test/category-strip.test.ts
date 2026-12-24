// The category of the start page strip is the text that the step pages show (R1-67): the item of
// the drive list (buildDriveItem) and the draft whose values come from the profile
// (profileFormValues) give the same text, for each drive of drives/, each category and language.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { profileFormValues } from '@prb/application';
import { loadDriveConfigText } from '@prb/drives';
import { buildDriveItem } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import { stripOfItem, stripOfView } from '../components/apply/steps.js';
import { draftView } from './apply-fixtures.js';

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'] as const;
const CATEGORIES = ['UR', 'SC', 'ST', 'OBC', 'EWS'] as const;
const LANGS = ['en', 'bn'] as const;
const ALL_SECTIONS = ['personal', 'contact', 'address', 'education', 'languages'];

/** A loaded drive: its facts and its rules. */
type Loaded = Parameters<typeof buildDriveItem>[0];

function fileText(code: string): string {
  // Vitest runs in apps/portal.
  return readFileSync(join(process.cwd(), '../../drives', code, 'v1.json'), 'utf8');
}

function loaded(text: string): Loaded {
  const result = loadDriveConfigText(text);
  if (!result.ok) throw new Error(`the drive does not load: ${JSON.stringify(result.errors)}`);
  return { facts: result.facts, rules: result.rules };
}

/** The profile facts of a complete profile with the category. */
function facts(category: string) {
  return {
    dateOfBirth: '1995-06-15',
    gender: 'male',
    category,
    permanentStateCode: 'IN-WB',
    permanentDistrictCode: null,
    permanentSubdivisionCode: null,
  };
}

/** Takes the code out of the values of each condition on the field (a leaf `in` or `not_in`). */
function dropValue(node: unknown, field: string, code: string): void {
  if (Array.isArray(node)) {
    node.forEach((part) => {
      dropValue(part, field, code);
    });
    return;
  }
  if (typeof node !== 'object' || node === null) return;
  const entry = node as { field?: unknown; values?: unknown };
  if (entry.field === field && Array.isArray(entry.values)) {
    entry.values = (entry.values as unknown[]).filter((value) => value !== code);
  }
  Object.values(node).forEach((value) => {
    dropValue(value, field, code);
  });
}

/** The drive AB: the text of wbp_cons_2024 v1 with the option O removed. */
function driveAB(): Loaded {
  const config = JSON.parse(fileText('wbp_cons_2024')) as {
    rules: {
      form: { fields: { id: string; options?: { code: string }[] }[] };
      [key: string]: unknown;
    };
  };
  const field = config.rules.form.fields.find((entry) => entry.id === 'category');
  if (field?.options === undefined) throw new Error('no field category');
  field.options = field.options.filter((option) => option.code !== 'O');
  const { rules } = config;
  dropValue([rules.eligibility, rules.age, rules.fee, rules.documents], 'category', 'O');
  return loaded(JSON.stringify(config));
}

describe('the category of the start page strip (R1-67)', () => {
  it('TC-R1-67-06 (unit) the start page and the step pages show the same category text', () => {
    let pairs = 0;
    for (const code of DRIVE_CODES) {
      const drive = loaded(fileText(code));
      for (const category of CATEGORIES) {
        const item = buildDriveItem(
          drive,
          { ...facts(category), completeSections: ALL_SECTIONS, pendingSections: [] },
          'open',
        );
        const { values } = profileFormValues(facts(category), drive.rules);
        // The draft has the category of the profile, as the server gives it (R1-93, R1-95: EWS).
        const base = draftView(code, { values, form: drive.rules.form });
        const personal = { ...base.profile.personal, category };
        const view = { ...base, profile: { ...base.profile, personal } };
        for (const lang of LANGS) {
          const fromItem = stripOfItem(item, lang).category;
          const label = `${code} ${category} ${lang}`;
          expect(fromItem, label).toBe(stripOfView(view, lang).category);
          expect(typeof fromItem, label).toBe('string');
          expect(fromItem, label).not.toBe('');
          pairs += 1;
        }
      }
    }
    expect(pairs).toBe(40);

    // (c) The drive AB with OBC: no single text on the start page; the step pages show the pick.
    const ab = driveAB();
    const item = buildDriveItem(
      ab,
      { ...facts('OBC'), completeSections: ALL_SECTIONS, pendingSections: [] },
      'open',
    );
    for (const lang of LANGS) {
      expect(stripOfItem(item, lang).category, lang).toBeUndefined();
    }
    const formValues = profileFormValues(facts('OBC'), ab.rules);
    expect(formValues.allowedOptions.category).toStrictEqual(['A', 'B']);
    const picked = draftView('wbp_cons_2024', {
      values: { ...formValues.values, category: 'A' },
      form: ab.rules.form,
    });
    expect(stripOfView(picked, 'en').category).toBe('OBC-A');
  });
});
