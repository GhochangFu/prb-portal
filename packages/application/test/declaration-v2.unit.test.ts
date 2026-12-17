// R1-61 P13: declaration item (d) of the v2 drives takes its wording from the answer of the field
// STANDARD_FIELDS.criminalCase. A new wording is a new set name (R1-16 P3).
import { readFileSync } from 'node:fs';
import { STANDARD_FIELDS } from '@prb/eligibility';
import { describe, expect, it } from 'vitest';
import {
  DECLARATION_CHOICE_ITEM,
  DEFAULT_DECLARATION_SETS,
  declarationOf,
} from '../src/declaration.js';
import { editedDrive, repoDrive } from './support/drives.js';

/** The text keys of packages/ui/i18n/<lang>.json. */
function textKeys(lang: 'en' | 'bn'): Set<string> {
  const file = new URL(`../../ui/i18n/${lang}.json`, import.meta.url);
  return new Set(Object.keys(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>));
}

describe('the declaration of the v2 drives', () => {
  it('TC-R1-61-84 declaration item (d) of v2', () => {
    expect(DECLARATION_CHOICE_ITEM).toBe('d');
    const cases = [
      ['kp_cons_2024', 'constable2024_v2'],
      ['wbp_cons_2024', 'constable2024_v2'],
      ['wbp_si_2024', 'si2024_v2'],
    ] as const;
    for (const [code, set] of cases) {
      const drive = repoDrive(code, 2);
      expect(drive.facts.declaration, code).toBeNull();
      const declaration = declarationOf(drive.facts, drive.rules);
      expect(declaration, code).toStrictEqual({
        source: 'default',
        set,
        items: DEFAULT_DECLARATION_SETS[set].map((id) => ({
          id,
          text: null,
          choiceField: id === 'd' ? STANDARD_FIELDS.criminalCase : null,
        })),
      });
      expect(declaration.items.find((item) => item.id === 'd')?.choiceField).toBe('criminal_case');
    }
    const k1 = repoDrive('kp_cons_2024', 1);
    const old = declarationOf(k1.facts, k1.rules);
    expect(old.set).toBe('constable2024');
    expect(old.items.find((item) => item.id === 'd')?.choiceField).toBeNull();
    for (const lang of ['en', 'bn'] as const) {
      const keys = textKeys(lang);
      for (const set of ['constable2024_v2', 'si2024_v2']) {
        for (const key of [`declaration.${set}.d.yes`, `declaration.${set}.d.no`]) {
          expect(keys.has(key), `${lang}: ${key}`).toBe(true);
        }
      }
    }
  });

  it('R1-61 P13 a drive declaration keeps choiceField null', () => {
    const items = [
      { id: 'd', en: 'I have no criminal case.', bn: 'আমার বিরুদ্ধে কোনো ফৌজদারি মামলা নেই।' },
      { id: 'e', en: 'I accept the rules.', bn: 'আমি নিয়মগুলি মেনে নিই।' },
    ];
    const drive = editedDrive(
      'wbp_cons_2024',
      (config) => {
        config.declaration = { items };
      },
      2,
    );
    expect(drive.rules.form.fields.some((f) => f.id === STANDARD_FIELDS.criminalCase)).toBe(true);
    expect(declarationOf(drive.facts, drive.rules)).toStrictEqual({
      source: 'drive',
      set: 'drive',
      items: items.map((item) => ({
        id: item.id,
        text: { en: item.en, bn: item.bn },
        choiceField: null,
      })),
    });
  });
});
