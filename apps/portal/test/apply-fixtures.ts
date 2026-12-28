// The fixtures of the application page tests (R1-14): the answer of the draft routes for a drive of
// drives/ (the form of the file, the values of P1 of the test-case file) and the item of the drive
// list of that drive.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DECLARATION_TEXTS,
  type DraftAddress,
  type DraftDeclarations,
  type DraftProfile,
  type DraftView,
  type FormModel,
} from '@prb/application/form';
import type { DriveListItem } from '@prb/eligibility';

export interface DriveFile {
  driveCode: string;
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  rules: { form: FormModel };
}

/** The 2 upload declarations of R1-60 at the current text versions: the upload step is complete with them. */
export function declaredBoth(): DraftDeclarations {
  const of = (id: 'photo' | 'signature') => ({
    textKey: DECLARATION_TEXTS[id].textKey,
    textVersion: DECLARATION_TEXTS[id].textVersion,
    lang: 'en' as const,
    tickedAt: '2024-03-10T06:00:00.000Z',
  });
  return { photo: of('photo'), signature: of('signature') };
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

/** The checklist of the preview of a drive of drives/ with no `previewChecklist` key (TC-R1-16-05). */
function checklistOf(code: string): DraftView['checklist'] {
  const file = driveFile(code);
  const fields = file.rules.form.fields;
  const shown = (id: string) =>
    fields.some((field) => field.id === id && field.showIf === undefined);
  const items: DraftView['checklist'] = [{ id: 'name', kind: 'name', fieldId: null }];
  for (const id of ['birth_date', 'gender', 'category', 'domicile_state']) {
    if (shown(id)) items.push({ id, kind: 'field', fieldId: id });
  }
  if (shown('post_option')) items.push({ id: 'post', kind: 'post', fieldId: 'post_option' });
  items.push({ id: 'photo', kind: 'photo', fieldId: null });
  items.push({ id: 'signature', kind: 'signature', fieldId: null });
  return items;
}

/** The default declaration set of a drive of drives/ (L2, P2). */
function declarationOf(code: string): DraftView['declaration'] {
  const si = driveFile(code).rules.form.fields.some((field) => field.id === 'paper_language');
  const ids = si ? ['a', 'b', 'c', 'd', 'e', 'f'] : ['a', 'b', 'c', 'd', 'e'];
  return {
    source: 'default',
    set: si ? 'si2024' : 'constable2024',
    items: ids.map((id) => ({ id, text: null, choiceField: null })),
  };
}

function masterOf(code: string, nameEn: string, nameBn: string) {
  return { code, nameEn, nameBn, active: true };
}

/** A permanent address of West Bengal with the master rows (the shape of the profile view). */
export const ADDRESS_WB: DraftAddress = {
  state: masterOf('36', 'West Bengal', 'পশ্চিমবঙ্গ'),
  line: '12 Station Road',
  district: masterOf('D01', 'Nadia', 'নদিয়া'),
  districtName: null,
  subdivision: masterOf('S01', 'Krishnanagar', 'কৃষ্ণনগর'),
  policeStation: masterOf('P01', 'Kotwali', 'কোতোয়ালি'),
  policeStationName: null,
  postOffice: 'Krishnanagar',
  pinCode: '741101',
  railwayStation: 'Krishnanagar City',
};

/** An address of another state: the 2 free-text names, no master district. */
export const ADDRESS_OTHER: DraftAddress = {
  state: masterOf('10', 'Bihar', 'বিহার'),
  line: '4 Gandhi Path',
  district: null,
  districtName: 'Patna',
  subdivision: null,
  policeStation: null,
  policeStationName: 'Kankarbagh',
  postOffice: 'Patna GPO',
  pinCode: '800001',
  railwayStation: 'Patna Junction',
};

/** The profile snapshot of the draft view (R1-61 P12): a complete profile with legacy fields. */
export function profileOf(changes: Partial<DraftProfile> = {}): DraftProfile {
  return {
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '1995-06-15',
      fatherName: 'SUBRATA MONDAL',
      motherName: 'MITA MONDAL',
      gender: 'female',
      category: 'UR',
      maritalStatus: 'married',
      husbandName: 'RAJESH MONDAL',
      religion: 'other',
      religionOther: 'Sarna',
      community: null,
      obcCommunity: null,
    },
    contact: { mobile: '9876500001', email: 'ananya@example.org' },
    address: {
      permanent: ADDRESS_WB,
      communicationSameAsPermanent: false,
      communication: ADDRESS_OTHER,
    },
    education: [
      {
        level: 'madhyamik',
        board: 'WBBSE',
        year: 2011,
        rollNumber: 'R123',
        marks: 61.5,
        grade: null,
      },
      {
        level: 'higher_secondary',
        board: 'WBCHSE',
        year: 2013,
        rollNumber: null,
        marks: null,
        grade: 'A',
      },
    ],
    languages: [{ language: 'bengali', ability: 'read_write_speak' }],
    ...changes,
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
    applicationNo: null,
    submittedAt: null,
    place: null,
    paymentState: null,
    names: file.names,
    advertisementNo: file.advertisementNo,
    window: 'open',
    closesAt: file.closesAt,
    // No drive of drives/ has a field that an edit can change.
    editWindow: null,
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
    applicant: { name: 'ANANYA MONDAL', fatherName: 'BIMAL MONDAL', motherName: 'RINA MONDAL' },
    profile: profileOf(),
    checklist: checklistOf(code),
    declaration: declarationOf(code),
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
    categoryLabel: { en: 'General', bn: 'সাধারণ' },
    ...changes,
  };
}
