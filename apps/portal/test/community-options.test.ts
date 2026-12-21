// R1-93 (owner decision 2026-12-21, community by category): the form hides an option of a
// pick-list that the value of its `limitBy` field (the drive category) does not allow. The EFR
// meaning: Rabha, Meche, Kachari and Garo are ST only, Koch/Rajbansi is SC only, Gorkha and Jalda
// are open to each category. A UR candidate (from West Bengal or another state) sees Gorkha and
// Jalda only.
import { readFileSync } from 'node:fs';
import type { DraftView, FieldIssue, FormModel } from '@prb/application/form';
import { describe, expect, it } from 'vitest';
import { fieldErrorText } from '../components/apply/messages.js';
import { shownOptions } from '../components/apply/span.js';
import { draftView, P1_FORM } from './apply-fixtures.js';

type Field = FormModel['fields'][number];

const ST = ['T'];
const OPTIONS: { code: string; allowedFor?: string[] }[] = [
  { code: 'gorkha' },
  { code: 'rabha', allowedFor: ST },
  { code: 'meche', allowedFor: ST },
  { code: 'kachari', allowedFor: ST },
  { code: 'koch_rajbansi', allowedFor: ['C'] },
  { code: 'jalda' },
  { code: 'garo', allowedFor: ST },
];

function communityField(section: string): Field {
  return {
    id: 'efr_community',
    section,
    type: 'pick_list',
    required: false,
    label: { en: 'Community', bn: 'সম্প্রদায়' },
    limitBy: 'category',
    options: OPTIONS.map((option) => ({
      ...option,
      label: { en: option.code, bn: option.code },
    })),
  };
}

function viewWith(category: string | undefined): DraftView {
  const base = draftView('wbp_cons_2024');
  const form = structuredClone(base.form);
  const section = form.sections[0]?.id ?? 'personal';
  form.fields.push(communityField(section));
  const values: DraftView['values'] = { ...P1_FORM };
  delete values.category;
  if (category !== undefined) values.category = category;
  return { ...base, form, values };
}

function shownCodes(category: string | undefined): string[] {
  const view = viewWith(category);
  const field = view.form.fields.find((item) => item.id === 'efr_community');
  if (field === undefined) throw new Error('no field');
  return shownOptions(field, view).map((option) => option.code);
}

function readMessages(lang: 'en' | 'bn'): Record<string, string> {
  const url = new URL(`../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Record<string, string>;
}

describe('R1-93 the community options by drive category', () => {
  it('TC-R1-93-60 a UR candidate (category G) sees Gorkha and Jalda only', () => {
    expect(shownCodes('G')).toStrictEqual(['gorkha', 'jalda']);
  });

  it('TC-R1-93-61 an ST candidate sees the 4 ST communities plus Gorkha and Jalda', () => {
    expect(shownCodes('T')).toStrictEqual(['gorkha', 'rabha', 'meche', 'kachari', 'jalda', 'garo']);
  });

  it('TC-R1-93-62 an SC candidate sees Koch/Rajbansi plus Gorkha and Jalda', () => {
    expect(shownCodes('C')).toStrictEqual(['gorkha', 'koch_rajbansi', 'jalda']);
  });

  it('TC-R1-93-63 with no category value the form shows each option (the engine cannot decide)', () => {
    expect(shownCodes(undefined)).toHaveLength(OPTIONS.length);
  });

  it('TC-R1-93-64 the error option_not_allowed has a text in English and Bengali', () => {
    expect(readMessages('en')['apply.error.option_not_allowed']).toBeTruthy();
    expect(readMessages('bn')['apply.error.option_not_allowed']).toBeTruthy();
    const view = viewWith('G');
    const issue: FieldIssue = {
      path: 'values.efr_community',
      fieldId: 'efr_community',
      code: 'option_not_allowed',
      params: {},
    };
    for (const lang of ['en', 'bn'] as const) {
      const text = fieldErrorText(lang, issue, view.form);
      expect(text, lang).toContain(lang === 'en' ? 'Community' : 'সম্প্রদায়');
    }
  });
});
