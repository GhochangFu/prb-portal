// R1-93 (owner decision 2026-12-21, point 2): a candidate whose profile category is EWS sees 1 line
// "Category: EWS" in step 1 and in the preview, and no line "Economically weaker section". The
// stored values stay category G and ews true.
import { readFileSync } from 'node:fs';
import type { DraftView } from '@prb/application/form';
import { describe, expect, it } from 'vitest';
import { profileFieldsShown, profileValueText } from '../components/apply/display.js';
import { checklistTextOf } from '../components/apply/preview/checklistText.js';
import { P1_FORM, draftView, profileOf } from './apply-fixtures.js';

type Messages = Record<string, string>;

function readMessages(lang: 'en' | 'bn'): Messages {
  const url = new URL(`../../../packages/ui/i18n/${lang}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')) as Messages;
}

function ewsView(): DraftView {
  const base = profileOf();
  return draftView('wbp_cons_2024', {
    values: { ...P1_FORM, category: 'G', ews: true },
    profile: { ...base, personal: { ...base.personal, category: 'EWS' } },
  });
}

function fieldOf(view: DraftView, id: string) {
  const field = view.form.fields.find((item) => item.id === id);
  if (field === undefined) throw new Error(id);
  return field;
}

describe('R1-93 the EWS category in the application form', () => {
  it('TC-R1-93-30 the texts apply.category.ews exist in English and Bengali', () => {
    expect(readMessages('en')['apply.category.ews']).toBe('EWS');
    expect(readMessages('bn')['apply.category.ews']).toBe('ইডব্লিউএস');
  });

  it('TC-R1-93-31 profile EWS: the category value is EWS, the stored value stays G', () => {
    const view = ewsView();
    expect(profileValueText(fieldOf(view, 'category'), view, 'en')).toBe('EWS');
    expect(profileValueText(fieldOf(view, 'category'), view, 'bn')).toBe('ইডব্লিউএস');
    expect(view.values.category).toBe('G');
    expect(view.values.ews).toBe(true);
  });

  it('TC-R1-93-32 profile EWS: the field ews is not a shown profile field', () => {
    const view = ewsView();
    const ids = profileFieldsShown(view.form.fields, view).map((field) => field.id);
    expect(ids).toContain('category');
    expect(ids).not.toContain('ews');
  });

  it('TC-R1-93-33 profile UR: the category is General and the field ews shows', () => {
    const view = draftView();
    expect(profileValueText(fieldOf(view, 'category'), view, 'en')).toBe('General');
    const ids = profileFieldsShown(view.form.fields, view).map((field) => field.id);
    expect(ids).toContain('ews');
  });

  it('TC-R1-93-34 the checklist box of the category says EWS', () => {
    const view = ewsView();
    const item = view.checklist.find((box) => box.fieldId === 'category');
    if (item === undefined) throw new Error('no category box');
    expect(checklistTextOf('en', view, item)).toBe('My category is EWS');
  });
});
