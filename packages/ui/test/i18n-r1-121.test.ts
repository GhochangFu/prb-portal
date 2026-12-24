// R1-121: the texts of the edit dates on the page "Application submitted". They are the words of the
// preview page (`preview.lockEdit.*`) without "After you submit".
import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json' with { type: 'json' };
import bn from '../i18n/bn.json' with { type: 'json' };
import { R1_121_KEYS } from './support/i18n-later.js';

type Messages = Record<string, string>;

const EN: Messages = {
  'submitted.edit.one':
    'You can still change some answers 1 time, only in this period: {from} to {to}.',
  'submitted.edit.many':
    'You can still change some answers up to {count} times, only in this period: {from} to {to}.',
};

function placeholdersOf(text: string): string[] {
  return [...text.matchAll(/\{[a-z]+\}/g)].map((match) => match[0]).sort();
}

describe('the texts of R1-121', () => {
  it('TC-R1-121-10 the 2 new keys are in the 2 files, with the words of the preview page', () => {
    const files: Record<'en' | 'bn', Messages> = { en, bn };
    const isNew = (key: string): boolean => key.startsWith('submitted.edit.');
    expect(Object.keys(files.en).filter(isNew)).toEqual(R1_121_KEYS);
    expect(Object.keys(files.bn).filter(isNew)).toEqual(R1_121_KEYS);
    for (const key of R1_121_KEYS) {
      const preview = key.replace('submitted.edit.', 'preview.lockEdit.');
      expect(files.en[key]).toBe(EN[key]);
      for (const lang of ['en', 'bn'] as const) {
        const text = files[lang][key] ?? '';
        const period = (value: string) => value.slice(value.lastIndexOf('{from}'));
        expect(placeholdersOf(text), `${lang} ${key}`).toEqual(
          placeholdersOf(files[lang][preview] ?? ''),
        );
        expect(period(text), `${lang} ${key}`).toBe(period(files[lang][preview] ?? ''));
      }
      expect(files.bn[key], key).not.toMatch(/[0-9]/);
    }
  });
});
