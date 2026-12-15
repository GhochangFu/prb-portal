import { describe, expect, it } from 'vitest';
import { checklistOf } from '../src/checklist.js';
import { effectiveValues } from '../src/merge.js';
import type { ChecklistItem } from '../src/view-types.js';
import type { LoadedDrive } from './support/drives.js';
import { EDU_W, SVC_N, editedDrive, profileOf, repoDrive } from './support/drives.js';

const P1 = profileOf();
const SI_VALUES = {
  ...P1.values,
  departmental: false,
  post_option: 'UB',
  paper_language: 'BN',
  class_x_year: 2011,
  hs_year: 2013,
  graduation_year: 2016,
};
const CONS_VALUES = { ...P1.values, ...SVC_N, ...EDU_W };
const DEFAULT_IDS = ['name', 'birth_date', 'gender', 'category', 'domicile_state'];

function boxes(drive: LoadedDrive, values: Record<string, unknown>): ChecklistItem[] {
  const { result } = effectiveValues(drive.rules, values, P1);
  return checklistOf({
    previewChecklist: drive.facts.previewChecklist,
    rules: drive.rules,
    visibleFields: result.visibleFields,
  });
}

function idsOf(items: ChecklistItem[]): string[] {
  return items.map((item) => item.id);
}

describe('checklistOf', () => {
  it('TC-R1-16-05 default checklist and the list from the drive', () => {
    // (a) No list, no post field.
    const cons = repoDrive('wbp_cons_2024');
    expect(cons.facts.previewChecklist).toBeNull();
    const a = boxes(cons, CONS_VALUES);
    expect(idsOf(a)).toEqual([...DEFAULT_IDS, 'photo', 'signature']);
    expect(a.map((item) => item.kind)).toEqual([
      'name',
      'field',
      'field',
      'field',
      'field',
      'photo',
      'signature',
    ]);
    expect(a).toContainEqual({ id: 'name', kind: 'name', fieldId: null });
    expect(a).toContainEqual({ id: 'photo', kind: 'photo', fieldId: null });
    expect(a).toContainEqual({ id: 'signature', kind: 'signature', fieldId: null });
    expect(a).toContainEqual({ id: 'gender', kind: 'field', fieldId: 'gender' });

    // (b) No list, a post field with a value.
    const b = boxes(repoDrive('wbp_si_2024'), SI_VALUES);
    expect(idsOf(b)).toEqual([...DEFAULT_IDS, 'post', 'photo', 'signature']);
    expect(b[5]).toStrictEqual({ id: 'post', kind: 'post', fieldId: 'post_option' });

    // (c) The list of the drive.
    const listed = editedDrive('wbp_cons_2024', (config) => {
      config.previewChecklist = ['birth_date', 'class_x_year'];
    });
    const c = boxes(listed, CONS_VALUES);
    expect(idsOf(c)).toEqual(['birth_date', 'class_x_year', 'photo', 'signature']);
    expect(c[1]).toStrictEqual({ id: 'class_x_year', kind: 'field', fieldId: 'class_x_year' });

    // (d) The post field is hidden by showIf.
    const hiddenPost = editedDrive('wbp_si_2024', (config) => {
      const rules = config.rules as { form: { fields: Record<string, unknown>[] } };
      const post = rules.form.fields.find((field) => field.id === 'post_option');
      if (post === undefined) throw new Error('no post field');
      post.showIf = { op: 'is_true', field: 'departmental' };
    });
    expect(idsOf(boxes(hiddenPost, SI_VALUES))).toEqual([...DEFAULT_IDS, 'photo', 'signature']);

    // (e) A hidden field of the list has no box.
    const hiddenField = editedDrive('wbp_cons_2024', (config) => {
      config.previewChecklist = ['name', 'msp_from'];
    });
    expect(idsOf(boxes(hiddenField, CONS_VALUES))).toEqual(['name', 'photo', 'signature']);
  });

  it('R1-16 P2 the pseudo ID post of a list gives a box only when the post field is visible', () => {
    const listed = (code: string) =>
      editedDrive(code, (config) => {
        config.previewChecklist = ['post', 'name'];
      });
    expect(idsOf(boxes(listed('wbp_si_2024'), SI_VALUES))).toEqual([
      'post',
      'name',
      'photo',
      'signature',
    ]);
    expect(idsOf(boxes(listed('wbp_cons_2024'), CONS_VALUES))).toEqual([
      'name',
      'photo',
      'signature',
    ]);
  });

  it('R1-16 the default list has no birth date box when the drive has no age rule', () => {
    const noAge = editedDrive('wbp_cons_2024', (config) => {
      const rules = config.rules as Record<string, unknown>;
      delete rules.age;
    });
    const items = checklistOf({
      previewChecklist: null,
      rules: noAge.rules,
      visibleFields: ['birth_date', 'gender', 'category', 'domicile_state'],
    });
    expect(idsOf(items)).toEqual([
      'name',
      'gender',
      'category',
      'domicile_state',
      'photo',
      'signature',
    ]);
  });
});
