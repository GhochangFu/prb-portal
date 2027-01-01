// The check of the answer of the draft routes where the portal receives it: the portal does not
// cast an answer of another shape. A key that a newer API adds is dropped (z.object), not refused;
// the enums stay strict. The form is checked with the rule engine (parseRuleConfig).
import { z } from 'zod';
import { formRulesOf } from './form-rules.js';
import { PAYMENT_STATES } from './payment.js';
import type { FormModel } from './types.js';
import type { DraftDeclarations } from './declarations.js';
import type { DraftView } from './view-types.js';

const localText = z.object({ en: z.string(), bn: z.string() });

const limits = z.object({
  contentTypes: z.array(z.string()),
  minBytes: z.number().int().nonnegative(),
  maxBytes: z.number().int().nonnegative(),
  widthPx: z.number().int().positive().nullable(),
  heightPx: z.number().int().positive().nullable(),
});

const imageRule = z.object({
  contentTypes: z.array(z.string()),
  minBytes: z.number().int().nonnegative(),
  maxBytes: z.number().int().nonnegative(),
  widthPx: z.number().int().positive(),
  heightPx: z.number().int().positive(),
});

const draftFile = z.object({
  slot: z.string(),
  label: localText,
  required: z.literal(true),
  state: z.enum(['missing', 'checked']),
  sizeBytes: z.number().int().nonnegative().nullable(),
  contentType: z.string().nullable(),
  checkedAt: z.iso.datetime({ offset: true }).nullable(),
  limits,
});

const storedDeclaration = z.object({
  textKey: z.string(),
  textVersion: z.number().int().positive(),
  lang: z.enum(['en', 'bn']),
  tickedAt: z.iso.datetime({ offset: true }),
});

// requiredIf is each JSON object (planner decision P6): the portal reads it with checks.
const draftDocument = z.object({
  slot: z.string(),
  label: localText,
  // R1-153: only a document of a drive with these keys has them.
  caption: localText.exactOptional(),
  // R1-169: only when the saved answers meet the condition of the note.
  note: localText.exactOptional(),
  details: z.array(z.string()).exactOptional(),
  needed: z.boolean(),
  requiredIf: z.record(z.string(), z.unknown()).nullable(),
  limits,
});

const ruleItem = z.object({
  ruleId: z.string(),
  outcome: z.enum(['meets', 'does_not_meet', 'unknown']),
  reason: z
    .enum(['over_age', 'under_age', 'no_band', 'depends_on_claim', 'depends_on_form'])
    .nullable(),
  text: localText,
  value: localText.nullable(),
  params: z.record(z.string(), z.number()).nullable(),
  // R1-158: without this line the browser removes the field, and the page does not stop (R1-157).
  fieldId: z.string().exactOptional(),
});

const master = z.object({
  code: z.string(),
  nameEn: z.string(),
  nameBn: z.string(),
  active: z.boolean(),
});

const address = z.object({
  state: master,
  line: z.string(),
  district: master.nullable(),
  districtName: z.string().nullable(),
  subdivision: master.nullable(),
  policeStation: master.nullable(),
  policeStationName: z.string().nullable(),
  postOffice: z.string(),
  pinCode: z.string(),
  railwayStation: z.string(),
});

// R1-61 P12: the profile snapshot without profileVersion. No default: the API is deployed before
// the portal.
const draftProfile = z.object({
  personal: z.object({
    name: z.string(),
    dateOfBirth: z.string(),
    fatherName: z.string().nullable(),
    motherName: z.string().nullable(),
    gender: z.string().nullable(),
    category: z.string().nullable(),
    maritalStatus: z.string().nullable(),
    husbandName: z.string().nullable(),
    religion: z.string().nullable(),
    religionOther: z.string().nullable(),
    community: z.string().nullable(),
    // R1-142: the code of the OBC community.
    obcCommunity: z.string().nullable().optional(),
  }),
  contact: z.object({ mobile: z.string(), email: z.string() }),
  address: z
    .object({
      permanent: address,
      communicationSameAsPermanent: z.boolean().nullable(),
      communication: address.nullable(),
    })
    .nullable(),
  education: z.array(
    z.object({
      level: z.string(),
      board: z.string(),
      year: z.number(),
      rollNumber: z.string().nullable(),
      marks: z.number().nullable(),
      grade: z.string().nullable(),
    }),
  ),
  languages: z.array(z.object({ language: z.string(), ability: z.string() })),
});

const checklistItem = z.object({
  id: z.string(),
  kind: z.enum([
    'name',
    'field',
    'post',
    'photo',
    'signature',
    'profile',
    'exempted',
    'sportsPerson',
  ]),
  fieldId: z.string().nullable(),
});

const declaration = z.object({
  source: z.enum(['drive', 'default']),
  set: z.enum(['drive', 'constable2024', 'si2024', 'constable2024_v2', 'si2024_v2']),
  items: z.array(
    z.object({ id: z.string(), text: localText.nullable(), choiceField: z.string().nullable() }),
  ),
});

const draftView = z.object({
  driveCode: z.string(),
  configVersion: z.number().int().positive(),
  version: z.number().int().positive(),
  state: z.enum(['draft', 'submitted']),
  applicationNo: z.string().nullable(),
  submittedAt: z.iso.datetime({ offset: true }).nullable(),
  place: z.string().nullable(),
  // No default (R1-69 P6): an answer with no payment state is not a view.
  paymentState: z.enum(PAYMENT_STATES).nullable(),
  names: localText,
  advertisementNo: z.string(),
  window: z.enum(['open', 'upcoming', 'closed']),
  closesAt: z.iso.datetime({ offset: true }),
  // No default: an answer with no fact of the edit is not a view (the preview states it).
  editWindow: z
    .object({
      opensAt: z.iso.datetime({ offset: true }),
      closesAt: z.iso.datetime({ offset: true }),
      maxEdits: z.number().int().positive(),
      fields: z.array(z.string()).min(1),
    })
    .nullable(),
  savedAt: z.iso.datetime({ offset: true }).nullable(),
  form: z.unknown(),
  values: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  fromProfile: z.array(z.string()),
  allowedOptions: z.record(z.string(), z.array(z.string())),
  visibleFields: z.array(z.string()),
  sections: z.array(
    z.object({ id: z.string(), state: z.enum(['not_started', 'incomplete', 'complete']) }),
  ),
  eligibility: z.object({
    overall: z.enum(['eligible', 'not_eligible', 'unknown']),
    rules: z.array(ruleItem),
  }),
  fee: z.object({ onlinePaise: z.number().int().nonnegative() }).nullable(),
  uploads: z.object({
    photo: imageRule,
    signature: imageRule,
    documents: z.object({
      contentTypes: z.array(z.string()),
      minBytes: z.number().int().nonnegative(),
      maxBytes: z.number().int().nonnegative(),
    }),
  }),
  files: z.array(draftFile),
  applicant: z.object({
    name: z.string(),
    fatherName: z.string().nullable(),
    motherName: z.string().nullable(),
  }),
  profile: draftProfile,
  checklist: z.array(checklistItem),
  declaration,
  // R1-60: no default (planner decision P6); the API is deployed before the portal.
  declarations: z.object({
    photo: storedDeclaration.optional(),
    signature: storedDeclaration.optional(),
  }),
  documents: z.array(draftDocument),
  applicantName: z.string(),
  // R1-152: an API of before it does not send the key.
  examYears: z.record(z.string(), z.number().nullable()).exactOptional(),
  // R1-153: an API of before it does not send the key.
  latestDay: z.iso.date().exactOptional(),
  // R1-153: no key when the draft PDF is off.
  draftPdf: z.object({ fallback: z.boolean() }).exactOptional(),
  // R1-147: an API of before it does not send the 2 keys.
  profileChanged: z.boolean().exactOptional(),
  edited: z.boolean().exactOptional(),
});

/** The form, when the rule engine accepts it; else null. */
function formOf(value: unknown): FormModel | null {
  try {
    const form = formRulesOf(value as FormModel).form;
    return JSON.parse(JSON.stringify(form)) as FormModel;
  } catch {
    return null;
  }
}

/** The answer, or null for an answer of another shape. */
export function parseDraftView(value: unknown): DraftView | null {
  const result = draftView.safeParse(value);
  if (!result.success) {
    return null;
  }
  const form = formOf(result.data.form);
  if (form === null) {
    return null;
  }
  // A missing declaration has no key (not the key with undefined).
  const { photo, signature } = result.data.declarations;
  const declarations: DraftDeclarations = {
    ...(photo === undefined ? {} : { photo }),
    ...(signature === undefined ? {} : { signature }),
  };
  return { ...result.data, form, declarations };
}
