import { evaluateCandidate } from '@prb/drives';
import type { DriveFacts } from '@prb/drives';
import { GENERIC_RULE_TEXT, ageRuleText, ageValueText, ruleText } from '@prb/eligibility';
import type { ProfileFacts } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import { describe, expect, it, vi } from 'vitest';
import * as formEntry from '../src/form.js';
import * as mainEntry from '../src/index.js';
import { checkSection } from '../src/check.js';
import { checklistOf } from '../src/checklist.js';
import { declarationOf } from '../src/declaration.js';
import { effectiveValues } from '../src/merge.js';
import { profileFormValues } from '../src/profile-values.js';
import type { ProfileFormValues } from '../src/types.js';
import { buildDraftView, sectionStates } from '../src/view.js';
import type { DraftView } from '../src/view.js';
import { parseDraftView } from '../src/view-schema.js';
import type { DraftProfile } from '../src/view-types.js';
import { documentRowsOf } from '../src/uploads.js';
import {
  DRIVE_CODES,
  EDU_W,
  docsDrive,
  draftProfileOf,
  editedDrive,
  noFeeDrive,
  obcSplitDrive,
  profileOf,
  repoDrive,
  rulesOf,
  SVC_N,
  svcH,
} from './support/drives.js';

const CONS = repoDrive('wbp_cons_2024');
const P1_FACTS: ProfileFacts = {
  dateOfBirth: '1995-06-15',
  gender: 'male',
  category: 'UR',
  permanentStateCode: 'IN-WB',
  permanentDistrictCode: null,
  permanentSubdivisionCode: null,
};
const UPDATED = new Date('2024-03-10T06:30:00.000Z');
const FORBIDDEN_KEYS = [
  'age',
  'bands',
  'rows',
  'content',
  'contentHash',
  'bandId',
  'valuesUsed',
  'when',
  'check',
];
const VIEW_KEYS = [
  'driveCode',
  'configVersion',
  'version',
  'state',
  'applicationNo',
  'submittedAt',
  'place',
  'paymentState',
  'names',
  'advertisementNo',
  'window',
  'closesAt',
  // R1-97 (owner answer Q10): the edit after the submit.
  'editWindow',
  'savedAt',
  'form',
  'values',
  'fromProfile',
  'allowedOptions',
  'visibleFields',
  'sections',
  'eligibility',
  'fee',
  'uploads',
  'files',
  'applicant',
  'profile',
  'checklist',
  'declaration',
  'declarations',
  'documents',
  'applicantName',
];
const APPLICANT = { name: 'ANANYA MONDAL', fatherName: 'SUBRATA MONDAL', motherName: null };
const DRAFT_PROFILE = draftProfileOf();

interface ViewInput {
  drive?: { facts: DriveFacts; rules: RuleConfig };
  version?: number;
  fieldValues?: Record<string, unknown>;
  savedSections?: string[];
  profile?: ProfileFormValues;
  birthDate?: string;
  window?: 'open' | 'upcoming' | 'closed';
  onTextError?: (ruleId: string) => void;
  files?: { slot: string; sizeBytes: number; contentType: string; checkedAt: Date }[];
  submitted?: {
    applicationNo: string;
    submittedAt: Date;
    place: string;
    paymentState: 'pending' | 'not_required' | 'paid';
    editsLeft?: number;
    edited?: boolean;
  };
  declarations?: unknown;
  applicantName?: string;
  draftProfile?: DraftProfile;
  now?: Date;
  profileChanged?: boolean;
}

function view(input: ViewInput = {}): DraftView {
  const drive = input.drive ?? CONS;
  const profile = input.profile ?? profileFormValues(P1_FACTS, drive.rules);
  return buildDraftView({
    facts: drive.facts,
    rules: drive.rules,
    window: input.window ?? 'open',
    draft: {
      version: input.version ?? 1,
      fieldValues: input.fieldValues ?? profile.values,
      savedSections: input.savedSections ?? [],
      updatedAt: UPDATED,
      declarations: input.declarations ?? {},
    },
    profile,
    birthDate: input.birthDate ?? '1995-06-15',
    files: input.files ?? [],
    applicant: APPLICANT,
    draftProfile: input.draftProfile ?? DRAFT_PROFILE,
    applicantName: input.applicantName ?? 'ANANYA MONDAL',
    ...(input.onTextError === undefined ? {} : { onTextError: input.onTextError }),
    ...(input.submitted === undefined ? {} : { submitted: input.submitted }),
    ...(input.now === undefined ? {} : { now: input.now }),
    ...(input.profileChanged === undefined ? {} : { profileChanged: input.profileChanged }),
  });
}

/** Each key of an object tree. */
function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    value.forEach((entry) => keysOf(entry, out));
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, entry] of Object.entries(value)) {
      out.add(key);
      keysOf(entry, out);
    }
  }
  return out;
}

function ruleItem(draft: DraftView, ruleId: string) {
  return draft.eligibility.rules.find((rule) => rule.ruleId === ruleId);
}

describe('buildDraftView', () => {
  it.each(DRIVE_CODES)(
    'TC-R1-14-12 (view) %s: the form deep-equals the form of the file',
    (code) => {
      const drive = repoDrive(code);
      const draft = view({ drive });
      expect(draft.form).toEqual(drive.rules.form);
      expect(draft.form).not.toBe(drive.rules.form);
      expect(Object.isFrozen(draft.form)).toBe(false);
      // `uploads`, `files` and `documents` have the limits of the slots (the keys `documents`,
      // `limits`) and the conditions of the documents (R1-60 P6).
      const rest: Partial<DraftView> = { ...draft };
      delete rest.uploads;
      delete rest.files;
      delete rest.documents;
      const keys = keysOf(JSON.parse(JSON.stringify(rest)));
      for (const key of FORBIDDEN_KEYS) {
        expect(keys.has(key), `${code}: ${key}`).toBe(false);
      }
    },
  );

  it('TC-R1-14-12 (view) the keys and the values of a new draft', () => {
    const profile = profileFormValues(P1_FACTS, CONS.rules);
    const draft = view({ profile });
    expect(Object.keys(draft)).toEqual(VIEW_KEYS);
    const { result } = effectiveValues(CONS.rules, profile.values, profile);
    expect(draft).toMatchObject({
      driveCode: 'wbp_cons_2024',
      configVersion: 1,
      version: 1,
      state: 'draft',
      names: CONS.facts.names,
      advertisementNo: 'CONLADYCON24',
      window: 'open',
      closesAt: '2024-04-05T23:59:59+05:30',
      savedAt: null,
      values: profile.values,
      fromProfile: ['birth_date', 'gender', 'category', 'domicile_state', 'ews'],
      allowedOptions: {},
      visibleFields: result.visibleFields,
      sections: [
        { id: 'personal', state: 'not_started' },
        { id: 'service', state: 'not_started' },
        { id: 'education', state: 'not_started' },
      ],
      fee: { onlinePaise: 17000 },
      applicationNo: null,
      submittedAt: null,
      place: null,
      applicant: APPLICANT,
      checklist: checklistOf({
        previewChecklist: null,
        rules: CONS.rules,
        visibleFields: result.visibleFields,
        community: null,
      }),
      declaration: declarationOf(CONS.facts, CONS.rules),
    });
    expect(draft.applicant).not.toBe(APPLICANT);
    expect(draft.checklist.map((item) => item.id)).toEqual([
      'name',
      'birth_date',
      'gender',
      'category',
      'domicile_state',
      'photo',
      'signature',
    ]);
    expect(draft.declaration.set).toBe('constable2024');
    expect(draft.eligibility.overall).toBe(result.overall);
    expect(draft.eligibility.rules.map((rule) => rule.ruleId)).toEqual(
      result.rules.map((rule) => rule.ruleId),
    );
    expect(draft.fromProfile).not.toBe(profile.fromProfile);
  });

  it('TC-R1-14-12 (view) savedAt is null at version 1, else updated_at', () => {
    expect(view({ version: 1 }).savedAt).toBeNull();
    expect(view({ version: 2 }).savedAt).toBe('2024-03-10T06:30:00.000Z');
  });

  it('TC-R1-14-12 (view) the values have the current profile values and no hidden field', () => {
    const draft = view({
      fieldValues: { ...profileOf().values, category: 'C', service_group: 'N', service_years: 3 },
    });
    expect(draft.values.category).toBe('G');
    expect(draft.values).not.toHaveProperty('service_years');
    expect(draft.values.service_group).toBe('N');
  });

  it('TC-R1-14-12 (view) the age rule: meets, over_age, under_age, no_band, unknown', () => {
    const stored = { ...profileOf().values, service_group: 'N' };
    const meets = ruleItem(view({ fieldValues: stored }), 'age');
    expect(meets).toStrictEqual({
      ruleId: 'age',
      outcome: 'meets',
      reason: null,
      text: ageRuleText(CONS.rules, 'g_mf'),
      value: ageValueText(CONS.rules, '1995-06-15'),
      params: null,
    });
    const old = profileFormValues({ ...P1_FACTS, dateOfBirth: '1980-01-01' }, CONS.rules);
    expect(
      ruleItem(view({ profile: old, fieldValues: stored, birthDate: '1980-01-01' }), 'age'),
    ).toMatchObject({ outcome: 'does_not_meet', reason: 'over_age' });
    const young = profileFormValues({ ...P1_FACTS, dateOfBirth: '2010-01-01' }, CONS.rules);
    expect(
      ruleItem(view({ profile: young, fieldValues: stored, birthDate: '2010-01-01' }), 'age'),
    ).toMatchObject({ outcome: 'does_not_meet', reason: 'under_age' });

    const onlyGeneral = editedDrive('wbp_cons_2024', (config) => {
      const age = rulesOf(config).age as { bands: { id: string }[] };
      age.bands = age.bands.filter((band) => band.id === 'g_mf');
    });
    const sc = profileFormValues({ ...P1_FACTS, category: 'SC' }, onlyGeneral.rules);
    const noBand = ruleItem(view({ drive: onlyGeneral, profile: sc, fieldValues: stored }), 'age');
    expect(noBand).toMatchObject({ outcome: 'does_not_meet', reason: 'no_band' });
    expect(noBand?.text).toStrictEqual(ageRuleText(onlyGeneral.rules, null));

    const noBirthDate: ProfileFormValues = {
      values: { gender: 'M', category: 'G', domicile_state: '36', ews: false },
      fromProfile: ['gender', 'category', 'domicile_state', 'ews'],
      allowedOptions: {},
    };
    const unknown = ruleItem(
      view({ profile: noBirthDate, fieldValues: { service_group: 'N' }, birthDate: '' }),
      'age',
    );
    expect(unknown).toMatchObject({ outcome: 'unknown', reason: 'depends_on_form', value: null });
  });

  it('TC-R1-14-12 (view) P10: the service rules have params.years and the generic text', () => {
    // P5 (born 1990) is over the normal band, so the band of the home guards applies (O4).
    const p5 = profileOf({ birth_date: '1990-06-15' });
    const draft = view({
      profile: p5,
      fieldValues: { ...p5.values, ...svcH(3, 0, 0) },
      birthDate: '1990-06-15',
    });
    expect(ruleItem(draft, 'min_service')).toMatchObject({
      text: GENERIC_RULE_TEXT,
      value: null,
      params: { years: 3 },
    });
    expect(ruleItem(draft, 'min_age_after_service')).toMatchObject({
      text: GENERIC_RULE_TEXT,
      value: null,
      params: { years: 18 },
    });
    const other = ruleItem(draft, 'service_group_wb');
    expect(other).toStrictEqual({
      ruleId: 'service_group_wb',
      outcome: 'meets',
      reason: null,
      text: ruleText(CONS.rules, 'service_group_wb'),
      value: null,
      params: null,
    });
    expect(ruleItem(view(), 'min_service')).toBeUndefined();
  });

  it('TC-R1-14-12 (view) the fee is null when the engine gives no fee', () => {
    const noCategory: ProfileFormValues = {
      values: { birth_date: '1995-06-15', gender: 'M', domicile_state: '36', ews: false },
      fromProfile: ['birth_date', 'gender', 'domicile_state', 'ews'],
      allowedOptions: { category: ['A', 'B'] },
    };
    const draft = view({ profile: noCategory });
    expect(draft.fee).toBeNull();
    expect(draft.allowedOptions).toStrictEqual({ category: ['A', 'B'] });
    expect(draft.values).not.toHaveProperty('category');
  });

  it('TC-R1-14-12 (view) a rule with no text gets the generic text and a call of onTextError', () => {
    const extra = {
      id: 't_no_text',
      kind: 'condition' as const,
      check: { op: 'eq' as const, field: 'gender', value: 'X' },
    };
    // A frozen object that inherits the parsed configuration: the engine reads it as parsed, but
    // the text of the extra rule cannot be made (the option X does not exist).
    const rules = Object.freeze(
      Object.create(CONS.rules, {
        eligibility: {
          enumerable: true,
          value: { rules: [...CONS.rules.eligibility.rules, extra] },
        },
      }) as RuleConfig,
    );
    expect(evaluateCandidate(rules, 'x', {}).rules.map((rule) => rule.ruleId)).toContain(
      't_no_text',
    );
    const onTextError = vi.fn();
    const draft = view({ drive: { facts: CONS.facts, rules }, onTextError });
    expect(ruleItem(draft, 't_no_text')?.text).toStrictEqual(GENERIC_RULE_TEXT);
    expect(onTextError).toHaveBeenCalledWith('t_no_text');
    expect(() => view({ drive: { facts: CONS.facts, rules } })).not.toThrow();
  });
});

describe('the parts of R1-60', () => {
  const DOCS_DRIVE = docsDrive();
  const STORED = {
    textKey: 'upload.declaration.photo',
    textVersion: 1,
    lang: 'bn',
    tickedAt: '2024-03-10T06:30:00.000Z',
  } as const;
  const VALUES = { ...profileOf().values, ...SVC_N };

  it('TC-R1-60-51 (pure) the view has declarations, documents and applicantName', () => {
    const before = view({ drive: DOCS_DRIVE, version: 2, fieldValues: VALUES });
    const draft = view({
      drive: DOCS_DRIVE,
      version: 2,
      fieldValues: VALUES,
      declarations: { photo: STORED },
      applicantName: 'ANANYA MONDAL',
    });
    expect(draft.declarations).toEqual({ photo: STORED });
    expect(draft.applicantName).toBe('ANANYA MONDAL');
    expect(draft.documents).toEqual(documentRowsOf(DOCS_DRIVE.facts, DOCS_DRIVE.rules, VALUES));
    expect(draft.documents.map((row) => [row.slot, row.needed])).toEqual([
      ['document.madhyamik_admit', true],
      ['document.caste_cert', false],
      ['document.msp_cert', false],
      ['document.exsm_cert', false],
    ]);
    // `files` does not change (L3).
    expect(draft.files).toEqual(before.files);
    expect(draft.files.map((file) => file.slot)).toEqual([
      'photo',
      'signature',
      'document.madhyamik_admit',
    ]);
    expect(before.declarations).toEqual({});
    // A drive with no document.
    expect(view().documents).toEqual([]);
  });

  it('TC-R1-60-51 (pure) the view keeps only good stored declarations', () => {
    const draft = view({
      declarations: {
        photo: STORED,
        signature: { ...STORED, lang: 'hi' },
        document: STORED,
      },
    });
    expect(draft.declarations).toEqual({ photo: STORED });
    expect(view({ declarations: null }).declarations).toEqual({});
    expect(view({ declarations: [] }).declarations).toEqual({});
  });

  it('TC-R1-60-51 (schema) parseDraftView keeps the 3 parts; each is required', () => {
    const draft = view({
      drive: DOCS_DRIVE,
      version: 2,
      fieldValues: VALUES,
      declarations: { photo: STORED },
    });
    const json = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
    expect(parseDraftView(json)).toEqual(draft);
    expect(parseDraftView({ ...json, documents: undefined })).toBeNull();
    expect(parseDraftView({ ...json, declarations: undefined })).toBeNull();
    expect(parseDraftView({ ...json, applicantName: undefined })).toBeNull();
    expect(
      parseDraftView({ ...json, declarations: { photo: { ...STORED, tickedAt: 'today' } } }),
    ).toBeNull();
    expect(
      parseDraftView({ ...json, declarations: { photo: { ...STORED, textVersion: 0 } } }),
    ).toBeNull();
    const documents = json.documents as Record<string, unknown>[];
    expect(parseDraftView({ ...json, documents: [{ ...documents[0], needed: 'yes' }] })).toBeNull();
  });
});

describe('R1-147 a profile that changed after the start of the draft', () => {
  const SENT = {
    applicationNo: 'WC24000001',
    submittedAt: UPDATED,
    place: 'Kolkata',
    paymentState: 'pending' as const,
  };

  it('TC-R1-147-20 only a draft with true has the key', () => {
    expect(view({ profileChanged: true }).profileChanged).toBe(true);
    for (const input of [
      {},
      { profileChanged: false },
      { profileChanged: true, submitted: SENT },
    ]) {
      expect(view(input)).not.toHaveProperty('profileChanged');
    }
  });

  it('TC-R1-147-20 the portal accepts a view with the key and with no key', () => {
    const changed = view({ profileChanged: true });
    expect(parseDraftView(JSON.parse(JSON.stringify(changed)))).toStrictEqual(changed);
    expect(parseDraftView(JSON.parse(JSON.stringify(view())))).not.toHaveProperty('profileChanged');
  });

  it('TC-R1-147-24 only an application with a saved edit has the key edited', () => {
    const edited = view({ submitted: { ...SENT, edited: true } });
    expect(edited.edited).toBe(true);
    expect(parseDraftView(JSON.parse(JSON.stringify(edited)))).toStrictEqual(edited);
    for (const input of [{}, { submitted: SENT }, { submitted: { ...SENT, edited: false } }]) {
      expect(view(input)).not.toHaveProperty('edited');
    }
  });
});

describe('the edit window of the draft view', () => {
  const WINDOW = {
    opensAt: '2024-04-08T00:00:00+05:30',
    closesAt: '2024-04-14T23:59:59+05:30',
    maxEdits: 2,
  };
  const withWindow = (extra: Record<string, unknown>) =>
    editedDrive('wbp_cons_2024', (config) => {
      config.editWindow = { ...WINDOW, ...extra };
    });
  const DRIVE = withWindow({
    fields: ['category', 'service_years', 'class_x_year'],
    categoryChanges: [{ from: 'G', to: ['O'] }],
  });
  const HOME_GUARD = { ...profileFormValues(P1_FACTS, CONS.rules).values, service_group: 'H' };

  it('TC-R1-97-71 (view) the dates, the limit and the fields that the candidate can change', () => {
    const draft = view({ drive: DRIVE, fieldValues: HOME_GUARD });
    expect(draft.editWindow).toEqual({
      ...WINDOW,
      fields: ['category', 'service_years', 'class_x_year'],
    });
    // A field that does not show for the answers is not in the list.
    expect(view({ drive: DRIVE }).editWindow?.fields).toEqual(['category', 'class_x_year']);
    // The server refuses each change of a category with no pair (deny by default).
    const profile = profileFormValues({ ...P1_FACTS, category: 'SC' }, CONS.rules);
    expect(view({ drive: DRIVE, profile }).editWindow?.fields).toEqual(['class_x_year']);
  });

  it('TC-R1-97-71 (view) null when the candidate can change nothing', () => {
    // No edit window; an edit window with no field (each drive file of 2024).
    const none = editedDrive('wbp_cons_2024', (config) => {
      Reflect.deleteProperty(config, 'editWindow');
    });
    expect(view({ drive: none }).editWindow).toBeNull();
    expect(CONS.facts.editWindow).not.toBeNull();
    expect(view().editWindow).toBeNull();
    // Only a field that does not show.
    expect(view({ drive: withWindow({ fields: ['service_years'] }) }).editWindow).toBeNull();
    // The window of the version of the draft is over at the time of the read.
    const at = (iso: string) => view({ drive: DRIVE, now: new Date(iso) }).editWindow;
    expect(at('2024-04-14T18:29:59.999Z')).not.toBeNull();
    expect(at('2024-04-14T18:30:00.000Z')).toBeNull();
    // A submitted application with no count of the edits (the PDF job).
    const submitted = {
      applicationNo: 'WC24000001',
      submittedAt: UPDATED,
      place: 'Kolkata',
      paymentState: 'not_required' as const,
    };
    expect(view({ drive: DRIVE, submitted }).editWindow).toBeNull();
  });

  it('TC-R1-121-01 a submitted application: the window with the edits that are left', () => {
    const submitted = {
      applicationNo: 'WC24000001',
      submittedAt: UPDATED,
      place: 'Kolkata',
      paymentState: 'not_required' as const,
    };
    const after = (editsLeft: number, drive = DRIVE, now?: Date) =>
      view({
        drive,
        fieldValues: HOME_GUARD,
        submitted: { ...submitted, editsLeft },
        ...(now === undefined ? {} : { now }),
      }).editWindow;
    const fields = ['category', 'service_years', 'class_x_year'];
    // The count is the count that is left, not the limit of the drive (2).
    expect(after(2)).toEqual({ ...WINDOW, maxEdits: 2, fields });
    expect(after(1)).toEqual({ ...WINDOW, maxEdits: 1, fields });
    expect(after(0)).toBeNull();
    // The window is over; no window with a field (each drive file of 2024).
    expect(after(1, DRIVE, new Date('2024-04-14T18:29:59.999Z'))).not.toBeNull();
    expect(after(1, DRIVE, new Date('2024-04-14T18:30:00.000Z'))).toBeNull();
    expect(after(1, CONS)).toBeNull();
    const draft = view({ drive: DRIVE, submitted: { ...submitted, editsLeft: 1 } });
    expect(parseDraftView(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
  });

  it('TC-R1-97-71 (schema) parseDraftView keeps the edit window; it is required', () => {
    for (const draft of [view({ drive: DRIVE }), view()]) {
      const json = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
      expect(parseDraftView(json)).toEqual(draft);
      expect(parseDraftView({ ...json, editWindow: undefined })).toBeNull();
      expect(parseDraftView({ ...json, editWindow: { ...WINDOW, fields: 'x' } })).toBeNull();
    }
  });
});

describe('sectionStates', () => {
  it('TC-R1-14-14 (states) not_started, incomplete and complete', () => {
    const draft = view({
      version: 3,
      savedSections: ['personal', 'service'],
      fieldValues: { ...profileOf().values, service_group: 'H' },
    });
    expect(draft.sections).toStrictEqual([
      { id: 'personal', state: 'complete' },
      { id: 'service', state: 'incomplete' },
      { id: 'education', state: 'not_started' },
    ]);
  });

  it('TC-R1-14-14 (states) a stored category G with a current C makes personal incomplete', () => {
    const sc = profileFormValues({ ...P1_FACTS, category: 'SC' }, CONS.rules);
    const draft = view({
      version: 4,
      profile: sc,
      savedSections: ['personal', 'service', 'education'],
      fieldValues: { ...profileOf().values, ...svcH(3, 0, 0), ...EDU_W },
    });
    expect(draft.values.category).toBe('C');
    expect(draft.sections).toStrictEqual([
      { id: 'personal', state: 'incomplete' },
      { id: 'service', state: 'complete' },
      { id: 'education', state: 'complete' },
    ]);
  });

  it('TC-R1-14-14 (states) a saved section with no stored profile value is incomplete', () => {
    const profile = profileOf();
    const stored = { service_group: 'N' };
    const { result } = effectiveValues(CONS.rules, stored, profile);
    expect(sectionStates(CONS.rules, ['personal'], stored, profile, result)).toStrictEqual([
      { id: 'personal', state: 'incomplete' },
      { id: 'service', state: 'not_started' },
      { id: 'education', state: 'not_started' },
    ]);
  });

  it('TC-R1-14-14 (states) a cross-field error makes the section of its left field incomplete', () => {
    const si = repoDrive('wbp_si_2024');
    const profile = profileFormValues(P1_FACTS, si.rules);
    const stored = { ...profile.values, class_x_year: 2010, hs_year: 2011, graduation_year: 2014 };
    const { result } = effectiveValues(si.rules, stored, profile);
    const states = sectionStates(si.rules, ['personal', 'education'], stored, profile, result);
    expect(states).toContainEqual({ id: 'education', state: 'incomplete' });
    expect(states).toContainEqual({ id: 'personal', state: 'complete' });
  });
  it('TC-R1-14-14 (states) a profile field that showIf hides does not keep its section incomplete', () => {
    // ews is asked only of a UR candidate (as the rule vector tc-04); this candidate is SC.
    const rules = editedDrive('wbp_cons_2024', (config) => {
      const form = rulesOf(config).form as { fields: Record<string, unknown>[] };
      const ews = form.fields.find((field) => field.id === 'ews');
      if (ews === undefined) throw new Error('no ews field');
      ews.showIf = { op: 'eq', field: 'category', value: 'G' };
    }).rules;
    const profile = profileOf({ category: 'C' });
    const check = checkSection(rules, 'personal', {}, profile.values, profile);
    expect(check.issues).toEqual([]);
    expect(Object.hasOwn(check.stored, 'ews')).toBe(false);
    const { result } = effectiveValues(rules, check.stored, profile);
    expect(result.visibleFields).not.toContain('ews');
    expect(sectionStates(rules, ['personal'], check.stored, profile, result)).toContainEqual({
      id: 'personal',
      state: 'complete',
    });
  });
  it('TC-R1-14-14 (states) a stored category that the profile no longer allows is not used', () => {
    // The candidate saved personal as SC (C); the profile is now OBC, which this drive splits
    // into A and B. The stored C is not used: the section is incomplete and asks the category.
    const rules = obcSplitDrive().rules;
    const profile: ProfileFormValues = {
      values: { birth_date: '1995-06-15', gender: 'M', domicile_state: '36', ews: false },
      fromProfile: ['birth_date', 'gender', 'domicile_state', 'ews'],
      allowedOptions: { category: ['A', 'B'] },
    };
    const stored = { ...profileOf({ category: 'C' }).values };
    const { effective, result } = effectiveValues(rules, stored, profile);
    expect(effective).not.toHaveProperty('category');
    expect(result.fieldErrors).toContainEqual(
      expect.objectContaining({ path: 'values.category', code: 'required' }),
    );
    expect(sectionStates(rules, ['personal'], stored, profile, result)).toContainEqual({
      id: 'personal',
      state: 'incomplete',
    });
    const allowed = effectiveValues(rules, { ...stored, category: 'B' }, profile);
    expect(allowed.effective.category).toBe('B');
  });
});

describe('parseDraftView', () => {
  it('TC-R1-14-12 (view) the JSON of a view parses to the same view', () => {
    for (const code of DRIVE_CODES) {
      const draft = view({
        drive: repoDrive(code),
        version: 2,
        savedSections: ['personal'],
      });
      expect(parseDraftView(JSON.parse(JSON.stringify(draft))), code).toEqual(draft);
    }
    const service = view({ version: 2, fieldValues: { ...profileOf().values, ...svcH(3, 0, 0) } });
    expect(parseDraftView(JSON.parse(JSON.stringify(service)))).toEqual(service);
  });

  it('TC-R1-14-12 (view) an answer of another shape gives null', () => {
    const json = JSON.parse(JSON.stringify(view())) as Record<string, unknown>;
    expect(parseDraftView({})).toBeNull();
    expect(parseDraftView(null)).toBeNull();
    expect(parseDraftView({ ...json, window: 'later' })).toBeNull();
    expect(parseDraftView({ ...json, state: 'paid' })).toBeNull();
    expect(parseDraftView({ ...json, closesAt: '5 April 2024' })).toBeNull();
    expect(
      parseDraftView({ ...json, form: { sections: [], fields: [], crossFieldRules: [] } }),
    ).toBeNull();
    expect(parseDraftView({ ...json, form: undefined })).toBeNull();
    expect(parseDraftView({ ...json, values: { nco: [false] } })).toBeNull();
  });

  it('TC-R1-14-12 (view) a key that a newer API adds is dropped', () => {
    const draft = view();
    const parsed = parseDraftView({ ...JSON.parse(JSON.stringify(draft)), newKey: 1 });
    expect(parsed).toEqual(draft);
    expect(parsed).not.toHaveProperty('newKey');
  });
});

describe('the profile of the view', () => {
  it('R1-61 P12 the view has the profile', () => {
    const profile = draftProfileOf({ community: 'garwali' });
    const draft = view({ draftProfile: profile });
    expect(draft.profile).toStrictEqual(profile);
    expect(draft.profile).not.toBe(profile);
    expect(draft.profile.personal).not.toBe(profile.personal);
    expect(Object.keys(draft.profile)).toEqual([
      'personal',
      'contact',
      'address',
      'education',
      'languages',
    ]);
    const json = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
    expect(parseDraftView(json)).toEqual(draft);
    expect(parseDraftView({ ...json, profile: undefined })).toBeNull();
    expect(parseDraftView({ ...json, profile: { ...profile, personal: undefined } })).toBeNull();
    // A profile with no address (null) is a view.
    const noAddress = view({ draftProfile: { ...profile, address: null } });
    expect(parseDraftView(JSON.parse(JSON.stringify(noAddress)))).toEqual(noAddress);
  });

  it('R1-61 P10 P13 the view of a v2 drive: profile boxes and the v2 declaration', () => {
    const k2 = repoDrive('kp_cons_2024', 2);
    const profile = profileFormValues(P1_FACTS, k2.rules);
    const fieldValues = { ...profile.values, ...SVC_N, ...EDU_W, criminal_case: false };
    const draft = view({
      drive: k2,
      profile,
      fieldValues,
      draftProfile: draftProfileOf({ community: 'garwali' }),
    });
    expect(draft.checklist.filter((item) => item.kind === 'profile')).toHaveLength(7);
    expect(draft.checklist.find((item) => item.id === 'nco')?.kind).toBe('exempted');
    expect(draft.checklist.find((item) => item.id === 'msp')?.kind).toBe('sportsPerson');
    expect(draft.declaration.set).toBe('constable2024_v2');
    expect(parseDraftView(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
    const none = view({ drive: k2, profile, fieldValues, draftProfile: draftProfileOf() });
    expect(none.checklist.map((item) => item.id)).not.toContain('community');
  });
});

describe('the submitted view', () => {
  it('TC-R1-16-34 the submitted view', () => {
    const draft = view({
      version: 4,
      savedSections: ['personal', 'service', 'education'],
      submitted: {
        applicationNo: 'WC24000001',
        submittedAt: new Date('2024-03-10T06:30:00.000Z'),
        place: 'Kolkata',
        paymentState: 'pending',
      },
    });
    expect(Object.keys(draft)).toEqual(VIEW_KEYS);
    expect(draft).toMatchObject({
      state: 'submitted',
      applicationNo: 'WC24000001',
      submittedAt: '2024-03-10T06:30:00.000Z',
      place: 'Kolkata',
      applicant: APPLICANT,
    });
    expect(parseDraftView(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
    const json = JSON.parse(JSON.stringify(draft)) as Record<string, unknown>;
    expect(parseDraftView({ ...json, state: 'paid' })).toBeNull();
    expect(parseDraftView({ ...json, submittedAt: '10 March 2024' })).toBeNull();
    expect(parseDraftView({ ...json, applicant: { name: 'X' } })).toBeNull();
    expect(
      parseDraftView({ ...json, checklist: [{ id: 'x', kind: 'other', fieldId: null }] }),
    ).toBeNull();
    expect(
      parseDraftView({ ...json, declaration: { source: 'file', set: 'drive', items: [] } }),
    ).toBeNull();
    expect(
      parseDraftView({ ...json, declaration: { source: 'drive', set: 'si2025', items: [] } }),
    ).toBeNull();
  });

  it('TC-R1-16-34 a draft has no application number, no time and no place', () => {
    const draft = view();
    expect(draft).toMatchObject({
      state: 'draft',
      applicationNo: null,
      submittedAt: null,
      place: null,
    });
  });

  it('TC-R1-69-20 (unit) paymentState in the view', () => {
    expect(view().paymentState).toBeNull();
    const submittedAt = new Date('2024-03-10T06:30:00.000Z');
    const zero = view({
      drive: noFeeDrive(),
      submitted: {
        applicationNo: 'TN24000001',
        submittedAt,
        place: 'Kolkata',
        paymentState: 'not_required',
      },
    });
    expect(zero.paymentState).toBe('not_required');
    expect(zero.fee).toEqual({ onlinePaise: 0 });
    const fee = view({
      submitted: {
        applicationNo: 'WC24000001',
        submittedAt,
        place: 'Kolkata',
        paymentState: 'pending',
      },
    });
    expect(fee.paymentState).toBe('pending');
    expect(fee.fee).toEqual({ onlinePaise: 17000 });
  });

  it('TC-R1-69-20 (schema) the schema of paymentState', () => {
    const json = JSON.parse(
      JSON.stringify(
        view({
          submitted: {
            applicationNo: 'WC24000001',
            submittedAt: new Date('2024-03-10T06:30:00.000Z'),
            place: 'Kolkata',
            paymentState: 'pending',
          },
        }),
      ),
    ) as Record<string, unknown>;
    for (const paymentState of ['not_required', 'pending', 'paid', null]) {
      expect(parseDraftView({ ...json, paymentState })).toMatchObject({ paymentState });
    }
    expect(parseDraftView({ ...json, paymentState: 'free' })).toBeNull();
    expect(parseDraftView({ ...json, paymentState: '' })).toBeNull();
    const absent: Record<string, unknown> = { ...json };
    delete absent.paymentState;
    expect(parseDraftView(absent)).toBeNull();
  });

  it('R1-16 P4 the declaration of the view of a drive with its own items', () => {
    const items = [{ id: 'truth', en: 'The statements are true.', bn: 'বিবৃতিগুলি সত্য।' }];
    const drive = editedDrive('wbp_cons_2024', (config) => {
      config.declaration = { items };
    });
    const draft = view({ drive });
    expect(draft.declaration).toStrictEqual({
      source: 'drive',
      set: 'drive',
      items: [{ id: 'truth', text: { en: items[0]?.en, bn: items[0]?.bn }, choiceField: null }],
    });
    expect(parseDraftView(JSON.parse(JSON.stringify(draft)))).toEqual(draft);
  });
});

describe('the entries', () => {
  it('TC-R1-14-12 (view) ./form has the browser functions; . has all of ./form and the view', () => {
    expect(Object.keys(formEntry).sort()).toEqual([
      'CHECKLIST_DIGEST_PATTERN',
      'DECLARATION_IDS',
      'DECLARATION_TEXTS',
      'PAYMENT_STATES',
      'PLACE_MAX',
      'PROFILE_DISPLAY_FIELDS',
      'checkSection',
      'checklistCanonicalOf',
      'checklistDigestOf',
      'checklistProfileOf',
      'communityFieldOf',
      'conditionFields',
      'declarationChangeOf',
      'detailColumnsOf',
      'detailFieldsOf',
      'detailsSectionOf',
      'editFormRulesOf',
      'effectiveValues',
      'feeAfterEdit',
      'formRulesOf',
      'isApplicationComplete',
      'isDeclarationId',
      'isOptionAllowed',
      'isPaymentState',
      'mergeSection',
      'parseDeclarationBody',
      'parseDraftView',
      'parsePlace',
      'parseSaveBody',
      'parseSlot',
      'parseSubmitBody',
      'paymentStateOf',
      'profileDisplayOf',
      'profileKeyOf',
      'sha256Hex',
      'storedDeclarationsOf',
    ]);
    expect(Object.keys(mainEntry).sort()).toEqual([
      'APPLICATION_SEQUENCE_DIGITS',
      'ApplicationNumberError',
      'CHECKLIST_DIGEST_PATTERN',
      'DECLARATION_CHOICE_ITEM',
      'DECLARATION_IDS',
      'DECLARATION_TEXTS',
      'DEFAULT_DECLARATION_SETS',
      'PAYMENT_STATES',
      'PHOTO_LABEL',
      'PLACE_MAX',
      'PROFILE_DISPLAY_FIELDS',
      'SIGNATURE_LABEL',
      'applicationColumnsOf',
      'applicationNumberOf',
      'applicationPrefixOf',
      'auditValuesOf',
      'buildDraftView',
      'checkSection',
      'checklistCanonicalOf',
      'checklistDigestOf',
      'checklistOf',
      'checklistProfileOf',
      'communityFieldOf',
      'conditionFields',
      'declarationChangeOf',
      'declarationOf',
      'detailColumnsOf',
      'detailFieldsOf',
      'detailsSectionOf',
      'documentRowsOf',
      'draftPdfDigestOf',
      'driveYearOf',
      'editFormRulesOf',
      'editedProfileValues',
      'effectiveValues',
      'feeAfterEdit',
      'formRulesOf',
      'formValuesOf',
      'isApplicationComplete',
      'isDeclarationId',
      'isOptionAllowed',
      'isPaymentState',
      'mergeSection',
      'parseDeclarationBody',
      'parseDraftPdfBody',
      'parseDraftPdfConfirmBody',
      'parseDraftView',
      'parseEditBody',
      'parseEditChanges',
      'parsePlace',
      'parseSaveBody',
      'parseSlot',
      'parseSubmitBody',
      'paymentStateOf',
      'planEdit',
      'profileDisplayOf',
      'profileFormValues',
      'profileKeyOf',
      'reasonFieldsOf',
      'requiredDocumentsOfEdit',
      'reuseDetails',
      'sectionStates',
      'serviceGroupOf',
      'sha256Hex',
      'storedDeclarationsOf',
      'uploadSlotsOf',
    ]);
  });
});
