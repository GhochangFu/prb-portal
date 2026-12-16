import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_DECLARATION_SETS, declarationOf } from '../src/declaration.js';
import { editedDrive, repoDrive } from './support/drives.js';

/** The text keys of packages/ui/i18n/en.json. */
function textKeys(): string[] {
  const file = new URL('../../ui/i18n/en.json', import.meta.url);
  return Object.keys(JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>);
}

describe('declarationOf', () => {
  it('TC-R1-16-04 the declaration set of each drive', () => {
    for (const code of ['wbp_cons_2024', 'kp_cons_2024']) {
      const drive = repoDrive(code);
      expect(drive.facts.declaration, code).toBeNull();
      expect(declarationOf(drive.facts, drive.rules), code).toStrictEqual({
        source: 'default',
        set: 'constable2024',
        items: ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id, text: null, choiceField: null })),
      });
    }
    for (const code of ['wbp_si_2024', 'kp_si_2023']) {
      const drive = repoDrive(code);
      expect(declarationOf(drive.facts, drive.rules), code).toStrictEqual({
        source: 'default',
        set: 'si2024',
        items: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id, text: null, choiceField: null })),
      });
    }
    const items = [
      { id: 'truth', en: 'The statements are true.', bn: 'বিবৃতিগুলি সত্য।' },
      { id: 'rules', en: 'I accept the rules.', bn: 'আমি নিয়মগুলি মেনে নিই।' },
    ];
    const drive = editedDrive('wbp_cons_2024', (config) => {
      config.declaration = { items };
    });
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

  it('TC-R1-16-04 each item of the default sets has a text key', () => {
    const keys = textKeys();
    // R1-61: the keys of the `_v2` sets come before the code of the sets (a later task).
    const setKeys = keys.filter((key) => key.startsWith('declaration.') && !key.includes('_v2.'));
    const expected = Object.entries(DEFAULT_DECLARATION_SETS).flatMap(([set, ids]) =>
      ids.map((id) => `declaration.${set}.${id}`),
    );
    expect([...setKeys].sort()).toEqual([...expected].sort());
  });
});
