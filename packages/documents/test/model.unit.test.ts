import type { DraftView } from '@prb/application';
import { t } from '@prb/ui/text';
import { describe, expect, it } from 'vitest';
import { labelsOf } from '../src/labels.js';
import { documentModelOf, sourceDigestOf, type ApplicationDocumentModel } from '../src/model.js';
import { viewA1, viewA10 } from '../src/test-support/seed.js';

type Row = ApplicationDocumentModel['sections'][number]['rows'][number];

function rows(model: ApplicationDocumentModel): Row[] {
  return model.sections.flatMap((section) => section.rows);
}

function valueOf(model: ApplicationDocumentModel, label: string): string | undefined {
  return rows(model).find((row) => row.label === label)?.value;
}

const DECLARATION_KEYS = ['a', 'b', 'c', 'd', 'e'] as const;

describe('documentModelOf', () => {
  it('TC-R1-17-13 the model has the values of the submitted view', () => {
    const view = viewA1();
    const model = documentModelOf(view, 'en');
    expect(model).toMatchObject({
      application_no: 'WC24000001',
      drive_name: view.names.en,
      advertisement_no: 'CONLADYCON24',
      name: 'ANANYA MONDAL',
      father_name: 'SUBHAS MONDAL',
      mother_name: '',
      place: 'Kolkata',
      submitted_on: '10 March 2024, 12:00 pm',
    });
    expect(model.sections.map((section) => section.title)).toEqual([
      'Personal details',
      'Service',
      'Education',
    ]);
    expect(valueOf(model, 'Date of birth')).toBe('15 June 1995');
    expect(valueOf(model, 'Category')).toBe('General');
    expect(valueOf(model, 'Economically weaker section')).toBe('No');
    expect(valueOf(model, 'Higher Secondary passed')).toBe('Yes');
    expect(valueOf(model, 'Class X: year of pass')).toBe('2011');
    expect(valueOf(model, 'Graduation: year of pass')).toBe('Not given');
    // Only the visible fields: the service years are hidden for the group N.
    expect(valueOf(model, 'Service: years')).toBeUndefined();
    expect(rows(model)).toHaveLength(view.visibleFields.length);
    expect(model.declarations).toEqual(
      DECLARATION_KEYS.map((id) => ({ text: t('en', `declaration.constable2024.${id}`) })),
    );
    expect(model.label).toEqual(labelsOf('en'));
  });

  it('TC-R1-17-25 the model is in the language of the candidate', () => {
    const model = documentModelOf(viewA10(), 'bn');
    expect(model.label).toEqual(labelsOf('bn'));
    expect(model.label).toMatchObject({
      title: 'আবেদনপত্র',
      application_no: t('bn', 'submitted.number'),
      advertisement_no: 'বিজ্ঞাপন নম্বর',
      submitted_on: 'জমা দেওয়ার সময়',
      name: t('bn', 'profile.field.name'),
      father_name: t('bn', 'profile.field.fatherName'),
      mother_name: t('bn', 'profile.field.motherName'),
      photo: 'ছবি',
      signature: 'স্বাক্ষর',
      declaration: t('bn', 'preview.declaration.title'),
      place: t('bn', 'preview.place'),
    });
    expect(Object.keys(labelsOf('bn'))).toHaveLength(11);
    expect(Object.keys(labelsOf('en')).sort()).toEqual(Object.keys(labelsOf('bn')).sort());
    expect(model.name).toBe('রাহুল মণ্ডল');
    expect(model.father_name).toBe('সুভাষ মণ্ডল');
    expect(model.submitted_on.startsWith('১০ মার্চ ২০২৪')).toBe(true);
    expect(model.place).toBe('কলকাতা');
    expect(model.application_no).toBe('WC24000002');
    expect(model.sections[0]?.title).toBe('ব্যক্তিগত তথ্য');
    expect(valueOf(model, 'দশম শ্রেণি: পাসের বছর')).toBe('২০১১');
    expect(valueOf(model, 'জন্ম তারিখ')).toBe('১৫ জুন ১৯৯৫');
    expect(valueOf(model, 'শ্রেণি')).toBe('সাধারণ');
    expect(model.declarations).toEqual(
      DECLARATION_KEYS.map((id) => ({ text: t('bn', `declaration.constable2024.${id}`) })),
    );
  });

  it('TC-R1-17-13 a view that is not submitted has no model', () => {
    const view: DraftView = { ...viewA1(), state: 'draft' };
    expect(() => documentModelOf(view, 'en')).toThrow('view_not_submitted');
    expect(() => documentModelOf({ ...viewA1(), submittedAt: null }, 'en')).toThrow(
      'view_not_submitted',
    );
  });

  it('TC-R1-17-13 the value texts follow the rules of the portal', () => {
    const view = viewA1();
    const model = documentModelOf(
      {
        ...view,
        values: {
          ...view.values,
          category: 'ZZ',
          birth_date: '1995-02-30',
          ews: 'x',
          class_x_year: { a: 1 } as unknown as string,
          hs_year: '',
        },
      },
      'en',
    );
    expect(valueOf(model, 'Category')).toBe('ZZ');
    expect(valueOf(model, 'Date of birth')).toBe('1995-02-30');
    expect(valueOf(model, 'Economically weaker section')).toBe('x');
    expect(valueOf(model, 'Class X: year of pass')).toBe('Not given');
    expect(valueOf(model, 'Higher Secondary: year of pass')).toBe('Not given');
    expect(
      valueOf(
        documentModelOf({ ...view, values: { ...view.values, birth_date: 19950615 } }, 'en'),
        'Date of birth',
      ),
    ).toBe('19950615');

    const withText = documentModelOf(
      {
        ...view,
        applicant: { name: 'A', fatherName: null, motherName: 'M' },
        declaration: {
          source: 'drive',
          set: 'drive',
          items: [
            { id: 'x', text: { en: 'Own text', bn: 'নিজের লেখা' }, choiceField: null },
            { id: 'zz', text: null, choiceField: null },
          ],
        },
      },
      'bn',
    );
    expect(withText.declarations).toEqual([{ text: 'নিজের লেখা' }]);
    expect(withText.father_name).toBe('');
    expect(withText.mother_name).toBe('M');
  });

  it('TC-R1-17-15 the digest changes with each part of the source', () => {
    const model = documentModelOf(viewA1(), 'en');
    const input = {
      model,
      images: { photo: 'a'.repeat(64), signature: 'b'.repeat(64) },
      template: { code: 'application_pdf_standard', version: 1 },
      language: 'en' as const,
    };
    const digest = sourceDigestOf(input);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(sourceDigestOf(structuredClone(input))).toBe(digest);
    const others = [
      sourceDigestOf({ ...input, model: { ...model, place: 'Howrah' } }),
      sourceDigestOf({ ...input, images: { ...input.images, photo: 'c'.repeat(64) } }),
      sourceDigestOf({ ...input, template: { ...input.template, version: 2 } }),
      sourceDigestOf({ ...input, language: 'bn' }),
    ];
    for (const other of others) expect(other).not.toBe(digest);
    expect(new Set(others).size).toBe(4);
    const reordered = Object.fromEntries(
      Object.entries(model).reverse(),
    ) as unknown as ApplicationDocumentModel;
    expect(sourceDigestOf({ ...input, model: reordered })).toBe(digest);
  });

  // R1-61 P13: a `_v2` set (the form has criminal_case) prints each item; item (d) follows the
  // answer of criminal_case (d.yes, d.no, else d.none), the rule of declarationTextOf of the portal.
  function v2View(set: 'constable2024_v2' | 'si2024_v2', answer: boolean | undefined): DraftView {
    const view = viewA1();
    const ids = set === 'si2024_v2' ? ['a', 'b', 'c', 'd', 'e', 'f'] : ['a', 'b', 'c', 'd', 'e'];
    const values: DraftView['values'] = { ...view.values };
    if (answer !== undefined) values.criminal_case = answer;
    return {
      ...view,
      values,
      declaration: {
        source: 'default',
        set,
        items: ids.map((id) => ({
          id,
          text: null,
          choiceField: id === 'd' ? 'criminal_case' : null,
        })),
      },
    };
  }

  it('R1-61 merge the PDF prints every item of a v2 declaration with the (d) wording of the answer', () => {
    for (const lang of ['en', 'bn'] as const) {
      const no = documentModelOf(v2View('constable2024_v2', false), lang);
      expect(no.declarations).toEqual(
        ['a', 'b', 'c', 'd.no', 'e'].map((key) => ({
          text: t(lang, `declaration.constable2024_v2.${key}` as Parameters<typeof t>[1]),
        })),
      );
      const yes = documentModelOf(v2View('constable2024_v2', true), lang);
      expect(yes.declarations[3]).toEqual({ text: t(lang, 'declaration.constable2024_v2.d.yes') });
      const none = documentModelOf(v2View('constable2024_v2', undefined), lang);
      expect(none.declarations[3]).toEqual({
        text: t(lang, 'declaration.constable2024_v2.d.none'),
      });
      const si = documentModelOf(v2View('si2024_v2', false), lang);
      expect(si.declarations).toEqual(
        ['a', 'b', 'c', 'd.no', 'e', 'f'].map((key) => ({
          text: t(lang, `declaration.si2024_v2.${key}` as Parameters<typeof t>[1]),
        })),
      );
    }
  });

  it('R1-61 merge a v1 set keeps the v1 text of (d) whatever the answer', () => {
    const view = viewA1();
    const model = documentModelOf(
      { ...view, values: { ...view.values, criminal_case: true } },
      'en',
    );
    expect(model.declarations[3]).toEqual({ text: t('en', 'declaration.constable2024.d') });
  });
});
