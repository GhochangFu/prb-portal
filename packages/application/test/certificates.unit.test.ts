// R1-153 part 1: the details of the certificates in the draft, its view and its edit (the test
// drive `cert_test` of @prb/drives).
import type { EditWindowFacts } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import {
  buildDraftView,
  checkSection,
  detailsSectionOf,
  documentRowsOf,
  editFormRulesOf,
  editedProfileValues,
  parseDraftView,
  planEdit,
  profileFormValues,
} from '../src/index.js';
import type { DraftValues, DraftView } from '../src/index.js';
import { certificateDrive, certificateFacts, detailsOf } from './support/certificates.js';
import { draftProfileOf } from './support/drives.js';

const DRIVE = certificateDrive();
const DAY = '2026-12-30';
const DETAILS = 'certificates';

function draftOf(category: string, answers: DraftValues = {}) {
  const profile = profileFormValues(certificateFacts(category), DRIVE.rules);
  return { profile, stored: { ...profile.values, driving_licence: false, ...answers } };
}

function view(
  category: string,
  answers: DraftValues = {},
  options: { now?: Date; saved?: string[]; submitted?: boolean } = {},
): DraftView {
  const { profile, stored } = draftOf(category, answers);
  return buildDraftView({
    ...DRIVE,
    window: 'open',
    draft: {
      version: 2,
      fieldValues: stored,
      savedSections: options.saved ?? ['personal'],
      updatedAt: new Date('2026-12-30T06:00:00.000Z'),
      declarations: {},
    },
    profile,
    birthDate: '2002-05-17',
    files: [],
    applicant: { name: 'ANANYA MONDAL', fatherName: null, motherName: null },
    draftProfile: draftProfileOf(),
    applicantName: 'ANANYA MONDAL',
    now: options.now ?? new Date('2026-12-30T06:00:00.000Z'),
    ...(options.submitted === true
      ? {
          submitted: {
            applicationNo: '1',
            submittedAt: new Date('2026-12-30T06:00:00.000Z'),
            place: 'Kolkata',
            paymentState: 'not_required' as const,
            editsLeft: 2,
          },
        }
      : {}),
  });
}

const stateOf = (draft: DraftView, id = DETAILS) =>
  draft.sections.find((section) => section.id === id)?.state;

describe('TC-R1-153-13 the save of the details section', () => {
  const save = (category: string, values: object, day: string | undefined = DAY) => {
    const { profile, stored } = draftOf(category);
    return checkSection(DRIVE.rules, DETAILS, values, stored, profile, day);
  };

  it('a missing detail does not stop the save', () => {
    const check = save('OBC', { obc_date: '2025-12-31' });
    expect(check.issues).toEqual([]);
    expect(check.stored).toMatchObject({ obc_date: '2025-12-31' });
    expect(check.result.requiredDocuments).toContain('obc_renewed_certificate');
  });

  it('a date in the future and a value that is too long are refused', () => {
    const check = save('OBC', { obc_date: '2026-12-31', obc_no: 'x'.repeat(61) });
    expect(check.issues).toEqual([
      expect.objectContaining({ fieldId: 'obc_no', code: 'too_long' }),
      {
        path: 'values.obc_date',
        fieldId: 'obc_date',
        code: 'future_date',
        params: { day: DAY },
      },
    ]);
  });

  it('another section still needs its answers', () => {
    const { profile } = draftOf('OBC');
    const check = checkSection(DRIVE.rules, 'personal', {}, profile.values, profile, DAY);
    expect(check.issues).toEqual([
      expect.objectContaining({ fieldId: 'driving_licence', code: 'required' }),
    ]);
  });

  it('the rules of the browser give the same answer', () => {
    const { profile, stored } = draftOf('OBC');
    const shown = view('OBC');
    const rules = editFormRulesOf(shown.form, shown.documents);
    const check = checkSection(rules, DETAILS, { obc_date: '2025-12-31' }, stored, profile, DAY);
    expect(check.issues).toEqual([]);
    expect(check.result.requiredDocuments).toContain('obc_renewed_certificate');
    expect(check.result.visibleFields).toContain('obc_renewed_date');
  });
});

describe('TC-R1-153-14 the view of the details', () => {
  it('the document has its caption and its details, and the view has the latest day', () => {
    const shown = view('EWS');
    const ews = shown.documents.find((document) => document.slot === 'document.ews_certificate');
    expect(ews?.caption?.en).toMatch(/^Upload the certificate in the Annexure-C format/);
    expect(ews?.details).toEqual(['ews_no', 'ews_date', 'ews_authority']);
    const plain = shown.documents.find((document) => document.slot === 'document.madhyamik');
    expect(plain).not.toHaveProperty('caption');
    expect(plain).not.toHaveProperty('details');
    expect(shown.latestDay).toBe(DAY);
    expect(detailsSectionOf(shown)).toBe(DETAILS);
    expect(detailsSectionOf({ ...shown, documents: [] })).toBeNull();
  });

  it('the section is incomplete with a missing detail, and complete with all of them', () => {
    expect(stateOf(view('EWS'))).toBe('not_started');
    const saved = ['personal', DETAILS];
    expect(stateOf(view('EWS', { ews_no: '1' }, { saved }))).toBe('incomplete');
    expect(stateOf(view('EWS', detailsOf('ews', '2026-04-01'), { saved }))).toBe('complete');
  });

  it('a candidate with no certificate has nothing to save: the section is complete', () => {
    expect(stateOf(view('UR'))).toBe('complete');
    expect(stateOf(view('UR'), 'personal')).toBe('complete');
  });

  it('a date after the day of the read: a draft is incomplete, an application keeps its result', () => {
    const answers = detailsOf('ews', '2026-12-30');
    const options = { now: new Date('2026-12-28T06:00:00.000Z'), saved: ['personal', DETAILS] };
    expect(stateOf(view('EWS', answers, options))).toBe('incomplete');
    const read = view('EWS', answers, { ...options, submitted: true });
    expect(stateOf(read)).toBe('complete');
    expect(read.values.ews_date).toBe('2026-12-30');
    expect(read.eligibility.overall).toBe('eligible');
  });

  it('the edit window names the details of a document that a new category needs', () => {
    const fields = view('UR').editWindow?.fields ?? [];
    expect(fields).toContain('category');
    expect(fields).toContain('obc_date');
  });
});

describe('TC-R1-169-03 the note of a document', () => {
  const NOTE = { en: 'The certificate must show this.', bn: 'শংসাপত্রে এটি থাকতে হবে।' };
  const noted = (driving: boolean) => {
    const documents = DRIVE.rules.documents.map((document) =>
      document.id === 'sc_certificate'
        ? {
            ...document,
            note: { when: { op: 'is_true' as const, field: 'driving_licence' }, text: NOTE },
          }
        : document,
    );
    const rules = { ...DRIVE.rules, documents };
    const { stored } = draftOf('SC', { driving_licence: driving });
    return documentRowsOf(DRIVE.facts, rules, stored);
  };
  const sc = (driving: boolean) =>
    noted(driving).find((document) => document.slot === 'document.sc_certificate');

  it('only the answers that meet the condition give the note', () => {
    expect(sc(true)).toMatchObject({ needed: true, note: NOTE });
    expect(sc(false)?.needed).toBe(true);
    expect(sc(false)).not.toHaveProperty('note');
    expect(noted(true).filter((document) => 'note' in document)).toHaveLength(1);
  });

  it('the view with a note is accepted', () => {
    const shown = { ...view('SC'), documents: noted(true) };
    expect(parseDraftView(JSON.parse(JSON.stringify(shown)))).toEqual(shown);
  });
});

describe('TC-R1-153-15 the shape of the view', () => {
  it('a view with and without the new keys is accepted', () => {
    const shown = view('EWS');
    expect(parseDraftView(JSON.parse(JSON.stringify(shown)))).toEqual(shown);
    const older = JSON.parse(JSON.stringify(shown)) as DraftView;
    Reflect.deleteProperty(older, 'latestDay');
    for (const document of older.documents) {
      Reflect.deleteProperty(document, 'caption');
      Reflect.deleteProperty(document, 'details');
    }
    expect(parseDraftView(older)).toEqual(older);
  });
});

describe('the edit of the details', () => {
  const window = DRIVE.facts.editWindow as EditWindowFacts;
  const plan = (
    category: string,
    answers: DraftValues,
    changes: Record<string, unknown>,
    uploadedSlots: string[] = [],
  ) => {
    const { profile, stored } = draftOf(category, answers);
    return planEdit({
      rules: DRIVE.rules,
      editWindow: window,
      stored,
      profile: editedProfileValues(profile, stored, window.fields),
      changes,
      uploadedSlots,
      day: '2027-01-31',
    });
  };

  it('TC-R1-153-20 the last date to apply is the latest date', () => {
    const answers = detailsOf('ews', '2026-05-01');
    expect(plan('EWS', answers, { ews_date: '2027-01-31' })).toMatchObject({ ok: true });
    expect(plan('EWS', answers, { ews_date: '2027-02-01' })).toMatchObject({
      code: 'draft_invalid',
      issues: [{ fieldId: 'ews_date', code: 'future_date', params: { day: '2027-01-31' } }],
    });
  });

  it('TC-R1-153-21 a new category needs the details of its certificate', () => {
    const slots = ['document.obc_certificate'];
    const changes = { category: 'O' };
    const missing = plan('UR', {}, changes, slots);
    if (missing.ok || missing.code !== 'draft_invalid') throw new Error('not refused');
    expect(missing.issues.map((issue) => `${issue.fieldId} ${issue.code}`)).toEqual([
      'obc_authority required',
      'obc_date required',
      'obc_no required',
    ]);
    const given = { ...changes, ...detailsOf('obc', '2026-02-01') };
    expect(plan('UR', {}, given)).toMatchObject({ code: 'document_needed' });
    expect(plan('UR', {}, given, slots)).toMatchObject({ ok: true });
  });
});
