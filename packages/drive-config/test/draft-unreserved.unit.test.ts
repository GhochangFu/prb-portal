// R1-149: a draft never starts with the word "General" for the category (owner decision of
// 2026-12-29). The recorder permits exactly this replacement. No database.
import { canonicalText, loadDriveConfigText } from '@prb/drives';
import type { Json } from '@prb/drives';
import { beforeAll, describe, expect, it } from 'vitest';
import { changedOutsideEditor } from '../src/draft/compare-source.js';
import { startTexts } from '../src/draft/tree.js';
import { objectOf, sourceOf } from './support/draft.js';
import type { SourceTexts } from './support/draft.js';
import type { JsonObject } from './support/trees.js';

const OLD = { en: 'General', bn: 'সাধারণ' };
const NEW = { en: 'Unreserved (UR)', bn: 'অসংরক্ষিত (ইউআর)' };
const TARGET = { driveCode: 'kp_cons_2027', version: 1 };

interface Field extends JsonObject {
  id: string;
  help?: { en: string; bn: string };
  options: { code: string; label: { en: string; bn: string } }[];
}

const fieldsOf = (tree: JsonObject): Field[] =>
  ((tree.rules as JsonObject).form as { fields: Field[] }).fields;

function categoryOf(tree: JsonObject): Field {
  const field = fieldsOf(tree).find(({ id }) => id === 'category');
  if (field === undefined) throw new Error('no category');
  return field;
}

function edited(text: string, edit: (tree: JsonObject) => void): string {
  const tree = objectOf(text);
  edit(tree);
  return canonicalText(tree as Json);
}

function draftOf(source: SourceTexts): SourceTexts {
  const texts = startTexts(source, TARGET);
  return { content: texts.config, candidates: texts.candidates, openPoints: source.openPoints };
}

let source: SourceTexts;
let draft: SourceTexts;

beforeAll(async () => {
  source = await sourceOf('kp_cons_2024', (tree) => {
    categoryOf(tree).help = {
      en: 'If you do not have one, select General (UR).',
      bn: 'না থাকলে সাধারণ (ইউ আর) নির্বাচন করুন।',
    };
  });
  draft = draftOf(source);
});

describe('the word for the category UR in a new draft', () => {
  it('TC-R1-149-01 the label and the help text have the new word', () => {
    expect(categoryOf(objectOf(source.content)).options[0]).toEqual({ code: 'G', label: OLD });
    const category = categoryOf(objectOf(draft.content));
    expect(category.options[0]).toEqual({ code: 'G', label: NEW });
    expect(category.help).toEqual({
      en: 'If you do not have one, select Unreserved (UR).',
      bn: 'না থাকলে অসংরক্ষিত (ইউআর) নির্বাচন করুন।',
    });
    expect(loadDriveConfigText(draft.content).ok).toBe(true);
  });

  it('TC-R1-149-02 the same word with a different meaning stays', () => {
    const label = { en: 'General duty', bn: 'সাধারণ' };
    const other = edited(source.content, (tree) => {
      tree.names = { en: 'General Duty Constable', bn: 'সাধারণ কর্তব্য' };
      const option = categoryOf(tree).options[1];
      if (option !== undefined) option.label = label;
    });
    const config = objectOf(startTexts({ ...source, content: other }, TARGET).config);
    expect(config.names).toEqual({ en: 'General Duty Constable', bn: 'সাধারণ কর্তব্য' });
    expect(categoryOf(config).options[1]?.label).toEqual(label);
  });

  it('TC-R1-149-03 the recorder permits only this replacement', () => {
    expect(changedOutsideEditor(source, draft)).toEqual([]);
    // A draft that started before R1-149 has the old words.
    const before = {
      ...draft,
      content: edited(source.content, (tree) => {
        tree.driveCode = TARGET.driveCode;
      }),
    };
    expect(changedOutsideEditor(source, before)).toEqual([]);
    const with1 = (edit: (field: Field) => void) =>
      changedOutsideEditor(source, {
        ...draft,
        content: edited(draft.content, (tree) => {
          edit(categoryOf(tree));
        }),
      });
    const setLabel = (en: string) => (field: Field) => {
      const option = field.options[0];
      if (option !== undefined) option.label = { ...option.label, en };
    };
    expect(with1(setLabel('Open'))).toHaveLength(1);
    // Not a mix of the old and the new words.
    expect(with1(setLabel('General'))).toHaveLength(1);
    // A source with the new word: a draft cannot bring the old one back.
    const back = { ...source, content: draft.content };
    expect(changedOutsideEditor(back, { ...draft, content: source.content })).not.toEqual([]);
  });
});
