// R1-61 Task 3: the texts of the legacy profile fields, the profile boxes of the preview and the
// 2 `_v2` declaration sets. Only new keys are added; no existing value changes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkTranslations } from '../src/text/index.js';
import {
  R1_61_COMMUNITIES,
  R1_61_KEYS,
  R1_61_MARITAL,
  R1_61_OPTION_KEYS,
  R1_61_RELIGIONS,
  R1_153_REMOVED,
} from './support/i18n-later.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const text = readFileSync(new URL(`../i18n/${lang}.json`, import.meta.url), 'utf8');
  return JSON.parse(text) as Messages;
}

const en = readMessages('en');
const bn = readMessages('bn');
const BENGALI = /[ঀ-৿]/;
const NO_WORDS = ['profile.read.religionOther', 'profile.read.marks'];

describe('the texts of the legacy profile fields', () => {
  it('TC-R1-61-01 the English names of the religions', () => {
    const names = R1_61_RELIGIONS.map((code) => en[`profile.religion.${code}`]);
    expect(names).toEqual([
      'Hinduism',
      'Islam',
      'Christianity',
      'Sikhism',
      'Jainism',
      'Buddhism',
      'Jewish',
      'Others',
    ]);
    for (const name of names) {
      expect(name).not.toMatch(/\d/);
    }
    for (const code of R1_61_RELIGIONS) {
      expect(code).not.toMatch(/\d/);
    }
  });

  it('TC-R1-61-02 the English names of the communities and the marital statuses', () => {
    expect(R1_61_COMMUNITIES.map((code) => en[`profile.community.${code}`])).toEqual([
      'Rajbansi',
      'Garwali',
      'Gorkha',
    ]);
    expect(R1_61_MARITAL.map((code) => en[`profile.maritalStatus.${code}`])).toEqual([
      'Unmarried',
      'Married',
    ]);
  });

  it('TC-R1-61-03 the Bengali names of the option lists', () => {
    expect(R1_61_OPTION_KEYS).toHaveLength(11);
    for (const key of R1_61_OPTION_KEYS) {
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(bn[key], `bn ${key}`).toBe(en[key]);
    }
    for (const key of R1_61_KEYS) {
      if (key in R1_153_REMOVED) continue;
      expect(en[key], `en ${key}`).toBeTruthy();
      expect(bn[key], `bn ${key}`).toBeTruthy();
    }
    expect(checkTranslations(en, bn)).toEqual([]);
    for (const key of [
      'profile.field.maritalStatus',
      'profile.maritalStatus.unmarried',
      'profile.maritalStatus.married',
    ]) {
      expect(bn[key], key).toMatch(BENGALI);
    }
  });

  it('R1-61 the 2 read patterns are the same in both languages', () => {
    for (const key of NO_WORDS) {
      expect(bn[key], key).toBe(en[key]);
    }
  });

  it('R1-61 the other new texts have a Bengali translation', () => {
    for (const key of R1_61_KEYS) {
      // The 2 patterns of the read view have only placeholders and signs.
      if (R1_61_OPTION_KEYS.includes(key) || NO_WORDS.includes(key)) continue;
      if (key in R1_153_REMOVED) continue;
      const value = bn[key] ?? '';
      expect(value, key).toMatch(BENGALI);
      expect(value, key).toBe(value.normalize('NFC'));
      // Each placeholder of the English text is in the Bengali text.
      for (const [placeholder] of (en[key] ?? '').matchAll(/\{[A-Za-z]+\}/g)) {
        expect(value, `${key} ${placeholder}`).toContain(placeholder);
      }
    }
  });

  it('R1-61 the key of each new text is in both files and is new', () => {
    expect(new Set(R1_61_KEYS).size).toBe(R1_61_KEYS.length);
    expect(en['profile.pending.link']).toBe('Edit {section}');
    expect(en['profile.read.religionOther']).toBe('{religion} ({text})');
    expect(en['profile.read.marks']).toBe('{marks}%');
    expect(en['preview.group.profile']).toBe('From your profile');
    expect(en['preview.check.exempted']).toBe('I belong to the exempted category: {value}');
    expect(en['preview.check.sportsPerson']).toBe('I am a Meritorious Sports Person: {value}');
    expect(bn['preview.check.sportsPerson']).toBe(
      'আমি একজন কৃতী ক্রীড়াবিদ (মেরিটোরিয়াস স্পোর্টস পার্সন): {value}',
    );
    expect(en['profile.error.community.community_category']).toBe(
      'Rajbansi is allowed only with the category Scheduled Caste (SC). Clear the community, or select SC.',
    );
  });

  it('R1-61 P13 the texts of the declaration sets', () => {
    const sets = [
      { v2: 'constable2024_v2', old: 'constable2024', ids: ['a', 'b', 'c', 'e'] },
      { v2: 'si2024_v2', old: 'si2024', ids: ['a', 'b', 'c', 'e', 'f'] },
    ] as const;
    for (const { v2, old, ids } of sets) {
      for (const messages of [en, bn]) {
        for (const id of ids) {
          expect(messages[`declaration.${v2}.${id}`], `${v2}.${id}`).toBe(
            messages[`declaration.${old}.${id}`],
          );
        }
      }
      for (const messages of [en, bn]) {
        for (const form of ['yes', 'no', 'none']) {
          expect(messages[`declaration.${v2}.d.${form}`], `${v2}.d.${form}`).toBeTruthy();
        }
      }
      expect(en[`declaration.${v2}.d.yes`]).not.toContain('have / have not');
      expect(en[`declaration.${v2}.d.no`]).not.toContain('have / have not');
      expect(en[`declaration.${v2}.d.yes`]).toContain('I have been');
      expect(en[`declaration.${v2}.d.no`]).toContain('I have not been');
      expect(en[`declaration.${v2}.d.yes`]).toBe(
        'I have been subjected to a criminal investigation involving moral turpitude.',
      );
      expect(en[`declaration.${v2}.d.no`]).toBe(
        'I have not been subjected to a criminal investigation involving moral turpitude.',
      );
      expect(bn[`declaration.${v2}.d.yes`]).not.toContain('হইনি');
      expect(bn[`declaration.${v2}.d.no`]).toBe(bn['declaration.si2024.d']);
    }
    expect(en['declaration.constable2024_v2.d.none']).toBe(en['declaration.constable2024.d']);
    expect(bn['declaration.constable2024_v2.d.none']).toBe(bn['declaration.constable2024.d']);
    expect(en['declaration.si2024_v2.d.none']).toBe(
      'I have / have not been subjected to a criminal investigation involving moral turpitude.',
    );
    expect(bn['declaration.si2024_v2.d.none']).toBe(bn['declaration.constable2024.d']);
  });
});
