// The fixtures of the application page tests (R1-14): the answer of the draft routes for a drive of
// drives/ (the form of the file, the values of P1 of the test-case file) and the item of the drive
// list of that drive.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DraftView, FormModel } from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';

interface DriveFile {
  driveCode: string;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  rules: { form: FormModel };
}

/** The parsed file drives/<code>/v1.json. */
export function driveFile(code: string): DriveFile {
  // Vitest runs in apps/portal (import.meta.url is not a file URL in jsdom).
  const file = join(process.cwd(), '../../drives', code, 'v1.json');
  return JSON.parse(readFileSync(file, 'utf8')) as DriveFile;
}

/** The 5 profile values of P1 in wbp_cons_2024 (TC-R1-14-01). */
export const P1_FORM = {
  birth_date: '1995-06-15',
  gender: 'M',
  category: 'G',
  domicile_state: '36',
  ews: false,
};
export const PROFILE_KEYS = ['birth_date', 'gender', 'category', 'domicile_state', 'ews'];

const PHOTO_LIMITS = {
  contentTypes: ['image/jpeg'],
  minBytes: 10240,
  maxBytes: 51200,
  widthPx: 138,
  heightPx: 177,
};
const SIGNATURE_LIMITS = {
  contentTypes: ['image/jpeg'],
  minBytes: 10240,
  maxBytes: 30720,
  widthPx: 350,
  heightPx: 90,
};

/** A file of the draft with no upload yet. */
function missingFile(slot: string, label: { en: string; bn: string }, limits: typeof PHOTO_LIMITS) {
  return {
    slot,
    label,
    required: true as const,
    state: 'missing' as const,
    sizeBytes: null,
    contentType: null,
    checkedAt: null,
    limits: { ...limits, contentTypes: [...limits.contentTypes] },
  };
}

/** A new draft of P1 in a drive of drives/ (version 1), with the changes. */
export function draftView(code = 'wbp_cons_2024', changes: Partial<DraftView> = {}): DraftView {
  const file = driveFile(code);
  const form = file.rules.form;
  return {
    driveCode: file.driveCode,
    configVersion: 1,
    version: 1,
    state: 'draft',
    names: file.names,
    advertisementNo: file.advertisementNo,
    window: 'open',
    closesAt: file.closesAt,
    savedAt: null,
    form,
    values: { ...P1_FORM },
    fromProfile: [...PROFILE_KEYS],
    allowedOptions: {},
    visibleFields: form.fields
      .filter((field) => field.showIf === undefined)
      .map((field) => field.id),
    sections: form.sections.map((section) => ({ id: section.id, state: 'not_started' })),
    eligibility: {
      overall: 'unknown',
      rules: [
        {
          ruleId: 'age',
          outcome: 'meets',
          reason: null,
          text: { en: 'Age on 1 January 2024: 18 to 30 years', bn: '১ জানুয়ারি ২০২৪ তারিখে বয়স' },
          value: { en: 'You are 28 years 6 months 17 days', bn: 'আপনার বয়স ২৮ বছর' },
          params: null,
        },
        {
          ruleId: 'min_service',
          outcome: 'unknown',
          reason: null,
          text: { en: 'Generic', bn: 'সাধারণ' },
          value: null,
          params: { years: 3 },
        },
      ],
    },
    fee: { onlinePaise: 17000 },
    // The legacy limits of a drive file with no `uploads` key.
    uploads: {
      photo: { ...PHOTO_LIMITS, contentTypes: [...PHOTO_LIMITS.contentTypes] },
      signature: { ...SIGNATURE_LIMITS, contentTypes: [...SIGNATURE_LIMITS.contentTypes] },
      documents: { contentTypes: ['application/pdf'], minBytes: 102400, maxBytes: 307200 },
    },
    files: [
      missingFile('photo', { en: 'Photograph', bn: 'ছবি' }, PHOTO_LIMITS),
      missingFile('signature', { en: 'Signature', bn: 'স্বাক্ষর' }, SIGNATURE_LIMITS),
    ],
    // R1-60 (lead decision L3): no declaration, no document of the drive, the name of P1.
    declarations: {},
    documents: [],
    applicantName: 'ANANYA MONDAL',
    ...changes,
  };
}

/** The item of the drive list of a drive of drives/ for P1. */
export function driveItem(
  code = 'wbp_cons_2024',
  changes: Partial<DriveListItem> = {},
): DriveListItem {
  const file = driveFile(code);
  return {
    driveCode: file.driveCode,
    version: 1,
    names: file.names,
    advertisementNo: file.advertisementNo,
    opensAt: file.opensAt,
    closesAt: file.closesAt,
    window: 'open',
    eligibility: {
      overall: 'eligible',
      missingSections: [],
      rules: [
        {
          ruleId: 'age',
          outcome: 'meets',
          reason: null,
          text: { en: 'Age on 1 January 2024: 18 to 30 years', bn: '১ জানুয়ারি ২০২৪ তারিখে বয়স' },
          value: { en: 'You are 28 years 6 months 17 days', bn: 'আপনার বয়স ২৮ বছর' },
        },
      ],
    },
    fee: { onlinePaise: 17000 },
    canStart: true,
    ...changes,
  };
}
