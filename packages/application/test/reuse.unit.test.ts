// R1-172: the rules to use a document of an earlier application again (the test drive `cert_test` of
// @prb/drives on both sides; each test changes what it needs).
import { describe, expect, it } from 'vitest';
import { effectiveValues, profileFormValues, reasonFieldsOf, reuseDetails } from '../src/index.js';
import type { DraftValues } from '../src/index.js';
import { certificateDrive, certificateFacts, detailsOf } from './support/certificates.js';
import type { JsonObject, LoadedDrive } from './support/drives.js';

const DRIVE = certificateDrive();
const DAY = '2026-12-30';

interface Side {
  drive?: LoadedDrive;
  category?: string;
  answers?: DraftValues;
}

function sideOf({ drive = DRIVE, category = 'SC', answers = {} }: Side) {
  const profile = profileFormValues(certificateFacts(category), drive.rules);
  const stored = { ...profile.values, driving_licence: false, ...answers };
  return { rules: drive.rules, profile, stored };
}

function reuse(documentId: string, from: Side, to: Side, day = DAY) {
  const source = sideOf(from);
  const values = effectiveValues(source.rules, source.stored, source.profile).effective;
  return reuseDetails({
    documentId,
    source: { rules: source.rules, values },
    target: { ...sideOf(to), day },
  });
}

/** The drive `cert_test` with changed rules, and with no edit window (it names the fields). */
const edited = (edit: (rules: JsonObject) => void): LoadedDrive =>
  certificateDrive((config) => {
    delete config.editWindow;
    edit(config.rules as JsonObject);
  });
const fieldsOf = (rules: JsonObject) => (rules.form as JsonObject).fields as JsonObject[];
const documentsOf = (rules: JsonObject) => rules.documents as JsonObject[];
const byId = (list: JsonObject[], id: string): JsonObject => {
  const found = list.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};
/** The details without 1 of them. */
const without = (details: Record<string, string>, id: string): Record<string, string> =>
  Object.fromEntries(Object.entries(details).filter(([key]) => key !== id));
const TEXT = { en: 'Invented', bn: 'পরীক্ষা' };
const choice = (id: string, codes: string[]): JsonObject => ({
  id,
  section: 'personal',
  type: 'pick_list',
  label: TEXT,
  required: true,
  options: codes.map((code) => ({ code, label: TEXT })),
});

describe('the reason of a document (R1-172)', () => {
  it('the fields of requiredIf without the detail fields', () => {
    expect([...reasonFieldsOf(DRIVE.rules, 'sc_certificate')]).toEqual(['category']);
    // The issue date of another certificate is a detail field: it does not count.
    expect([...reasonFieldsOf(DRIVE.rules, 'obc_renewed_certificate')]).toEqual(['category']);
    expect([...reasonFieldsOf(DRIVE.rules, 'madhyamik')]).toEqual([]);
    expect([...reasonFieldsOf(DRIVE.rules, 'no_such_document')]).toEqual([]);
  });

  it('TC-R1-172-01 the same category: the details of the source', () => {
    const details = detailsOf('sc', '2020-01-02');
    const result = reuse('sc_certificate', { answers: details }, {});
    expect(result).toMatchObject({ details, section: 'certificates' });
    expect(result?.stored).toMatchObject({ ...details, driving_licence: false });
  });

  it('TC-R1-172-02 another category: null', () => {
    const from = { answers: detailsOf('sc', '2020-01-02') };
    expect(reuse('sc_certificate', from, { category: 'OBC' })).toBeNull();
  });

  it('TC-R1-172-03 another choice that also needs the document: null', () => {
    const drive = edited((rules) => {
      fieldsOf(rules).push(choice('cadet_level', ['A', 'B', 'C']));
      documentsOf(rules).push({
        id: 'cadet_certificate',
        label: TEXT,
        requiredIf: { op: 'in', field: 'cadet_level', values: ['B', 'C'] },
      });
    });
    const at = (level: string): Side => ({ drive, answers: { cadet_level: level } });
    expect(reuse('cadet_certificate', at('B'), at('C'))).toBeNull();
    expect(reuse('cadet_certificate', at('B'), at('B'))).toMatchObject({ details: {} });
  });

  it('TC-R1-172-04 always needed in the source, for some answers in the target', () => {
    const community = (requiredIf?: JsonObject) =>
      edited((rules) => {
        fieldsOf(rules).push(choice('community', ['gorkha', 'garhwali', 'jharua']));
        documentsOf(rules).push({
          id: 'community_certificate',
          label: TEXT,
          ...(requiredIf === undefined ? {} : { requiredIf }),
        });
      });
    const source = community();
    const target = community({ op: 'in', field: 'community', values: ['gorkha', 'garhwali'] });
    const to: Side = { drive: target, answers: { community: 'gorkha' } };
    const from = (value: string): Side => ({ drive: source, answers: { community: value } });
    expect(reuse('community_certificate', from('gorkha'), to)).toMatchObject({ details: {} });
    expect(reuse('community_certificate', from('jharua'), to)).toBeNull();
    // The source has no such question: the reason is not known.
    const silent = edited((rules) => {
      documentsOf(rules).push({ id: 'community_certificate', label: TEXT });
    });
    expect(reuse('community_certificate', { drive: silent }, to)).toBeNull();
  });
});

describe('the details obey the rules of the new drive (R1-172)', () => {
  const ews = (date: string): Side => ({ answers: detailsOf('ews', date) });
  const wantsEws: Side = {};
  // The profile category EWS gives the answer of the field.
  const ofEws = (side: Side): Side => ({ ...side, category: 'EWS' });

  it('TC-R1-172-05 the first issue date of the new drive', () => {
    expect(reuse('ews_certificate', ofEws(ews('2026-03-31')), ofEws(wantsEws))).toBeNull();
    expect(reuse('ews_certificate', ofEws(ews('2026-04-01')), ofEws(wantsEws))).toMatchObject({
      details: detailsOf('ews', '2026-04-01'),
    });
  });

  it('a rule of the details that has no value to check: null', () => {
    const drive = edited((rules) => {
      byId(fieldsOf(rules), 'ews_date').required = false;
    });
    const details = without(detailsOf('ews', '2026-04-01'), 'ews_date');
    const from = ofEws({ drive, answers: details });
    expect(reuse('ews_certificate', from, ofEws({ ...wantsEws, drive }))).toBeNull();
  });

  it('TC-R1-172-06 a detail date after the day: null', () => {
    const from = { answers: detailsOf('sc', '2026-12-31') };
    expect(reuse('sc_certificate', from, {})).toBeNull();
    expect(reuse('sc_certificate', from, {}, '2026-12-31')).not.toBeNull();
  });

  it('TC-R1-172-07 a document with no condition and no details', () => {
    const result = reuse('madhyamik', { category: 'SC' }, { category: 'OBC' });
    expect(result).toMatchObject({ details: {}, section: null });
  });

  it('TC-R1-172-08 the document is not in the source, or is not needed there: null', () => {
    const fewer = edited((rules) => {
      rules.documents = documentsOf(rules).filter((document) => document.id !== 'madhyamik');
    });
    expect(reuse('madhyamik', { drive: fewer }, {})).toBeNull();
    expect(reuse('madhyamik', {}, { drive: fewer })).toBeNull();
    // Both sides have the same answer "no".
    expect(reuse('licence', {}, {})).toBeNull();
    const licence = { driving_licence: true, licence_no: 'TEST/licence/1' };
    expect(reuse('licence', { answers: licence }, {})).toBeNull();
  });

  it('TC-R1-172-09 a date that makes another document necessary is not a failed rule', () => {
    const obc = detailsOf('obc', '2025-05-01');
    const from = {
      category: 'OBC',
      answers: { ...obc, ...detailsOf('obc_renewed', '2026-02-03') },
    };
    const result = reuse('obc_certificate', from, { category: 'OBC' });
    expect(result?.details).toEqual(obc);
    expect(result?.stored).not.toHaveProperty('obc_renewed_no');
  });

  it('TC-R1-172-39 each detail is replaced, the details of another document stay', () => {
    const licence = { driving_licence: true, licence_no: 'TEST/licence/2' };
    const old = detailsOf('sc', '2020-01-02');
    const typed = { sc_no: 'NEW', sc_date: '2024-05-06', sc_authority: 'New Office' };
    const result = reuse('sc_certificate', { answers: old }, { answers: { ...licence, ...typed } });
    expect(result?.stored).toMatchObject({ ...old, ...licence });
    // An optional detail that the source does not have does not stay from the draft.
    const optional = edited((rules) => {
      byId(fieldsOf(rules), 'sc_authority').required = false;
    });
    const short = without(old, 'sc_authority');
    const mixed = reuse(
      'sc_certificate',
      { drive: optional, answers: short },
      { drive: optional, answers: typed },
    );
    expect(mixed?.details).toEqual(short);
    expect(mixed?.stored).not.toHaveProperty('sc_authority');
  });

  it('TC-R1-172-40 a required detail is missing, or the new drive does not show it: null', () => {
    const short = without(detailsOf('sc', '2020-01-02'), 'sc_authority');
    expect(reuse('sc_certificate', { answers: short }, {})).toBeNull();
    const hides = edited((rules) => {
      byId(fieldsOf(rules), 'sc_authority').showIf = { op: 'is_true', field: 'driving_licence' };
    });
    const from = { answers: detailsOf('sc', '2020-01-02') };
    expect(reuse('sc_certificate', from, { drive: hides })).toBeNull();
  });

  it('other details, or a detail of another type: null', () => {
    const from = { answers: detailsOf('sc', '2020-01-02') };
    const fewer = edited((rules) => {
      byId(documentsOf(rules), 'sc_certificate').details = ['sc_no', 'sc_date'];
      rules.form = {
        ...(rules.form as JsonObject),
        fields: fieldsOf(rules).filter((field) => field.id !== 'sc_authority'),
      };
    });
    expect(reuse('sc_certificate', from, { drive: fewer })).toBeNull();
  });
});
