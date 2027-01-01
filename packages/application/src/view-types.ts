// The types of the answer of the draft routes. They are in the entry `./form`, so this file
// imports only @prb/rules and types of @prb/drives (view.ts checks that a rule item is a DriveRuleItem of R1-13).
import type { UploadFacts } from '@prb/drives';
import type { LocalText } from '@prb/rules';
import type { DraftDeclarations } from './declarations.js';
import type { PaymentState } from './payment.js';
import type { DraftValues, FormModel, SectionState } from './types.js';

/** A rule row of the view: the rule item of R1-13 plus `params` (P10). */
export interface DraftRuleItem {
  ruleId: string;
  outcome: 'meets' | 'does_not_meet' | 'unknown';
  reason: 'over_age' | 'under_age' | 'no_band' | 'depends_on_claim' | 'depends_on_form' | null;
  text: LocalText;
  value: LocalText | null;
  /** `{ years }` for min_service and min_age_after_service, else null. */
  params: Record<string, number> | null;
  /**
   * R1-157: only for `does_not_meet`: the last visible answer of the form that the rule reads. A rule
   * that reads only profile values has none.
   */
  fieldId?: string;
}

/** The limits of a slot. `widthPx` and `heightPx` are null for a document. */
export interface SlotLimits {
  contentTypes: string[];
  minBytes: number;
  maxBytes: number;
  widthPx: number | null;
  heightPx: number | null;
}

/** A slot of the upload step: 'photo', 'signature' or `document.<id>`. */
export interface UploadSlot {
  slot: string;
  kind: 'photo' | 'signature' | 'document';
  label: { en: string; bn: string };
  limits: SlotLimits;
}

/** A required file of the draft and its state. It has no key and no link. */
export interface DraftFile {
  slot: string;
  label: { en: string; bn: string };
  required: true;
  state: 'missing' | 'checked';
  sizeBytes: number | null;
  contentType: string | null;
  /** ISO. */
  checkedAt: string | null;
  limits: SlotLimits;
}

/** A box of the preview checklist (R1-16; R1-61 P10, P22). */
export interface ChecklistItem {
  /** The ID of the box in the body: 'name', a field ID, 'post', a profile pseudo ID, 'photo' or
   *  'signature'. */
  id: string;
  kind: 'name' | 'field' | 'post' | 'photo' | 'signature' | 'profile' | 'exempted' | 'sportsPerson';
  /** The form field of the value. null for name, a profile box, photo and signature. */
  fieldId: string | null;
}

/** A master row of an address of the profile view. */
export interface DraftMaster {
  code: string;
  nameEn: string;
  nameBn: string;
  active: boolean;
}

/** An address of the profile view: the master rows of West Bengal, else the 2 free-text names. */
export interface DraftAddress {
  state: DraftMaster;
  line: string;
  district: DraftMaster | null;
  districtName: string | null;
  subdivision: DraftMaster | null;
  policeStation: DraftMaster | null;
  policeStationName: string | null;
  postOffice: string;
  pinCode: string;
  railwayStation: string;
}

/**
 * The profile snapshot without profileVersion (R1-61 P12): the profile view without `aadhaar`,
 * `completeSections` and `pendingSections`. A structural type: no import of @prb/profile.
 */
export interface DraftProfile {
  personal: {
    name: string;
    dateOfBirth: string;
    fatherName: string | null;
    motherName: string | null;
    gender: string | null;
    category: string | null;
    maritalStatus: string | null;
    husbandName: string | null;
    religion: string | null;
    religionOther: string | null;
    community: string | null;
    /** R1-142: the code of the OBC community; null or absent: none. */
    obcCommunity?: string | null | undefined;
  };
  contact: { mobile: string; email: string };
  address: {
    permanent: DraftAddress;
    communicationSameAsPermanent: boolean | null;
    communication: DraftAddress | null;
  } | null;
  education: {
    level: string;
    board: string;
    year: number;
    rollNumber: string | null;
    marks: number | null;
    grade: string | null;
  }[];
  languages: { language: string; ability: string }[];
}

/** An item of the declaration (R1-16). */
export interface DeclarationItemView {
  id: string;
  /** null: the text is the portal text `declaration.<set>.<id>`. */
  text: { en: string; bn: string } | null;
  /** The yes/no field that chooses the wording (R1-61 P13): item (d) of a `*_v2` set, else null. */
  choiceField: string | null;
}

/** The declaration of the drive (R1-16, lead decision L2). */
export interface DeclarationView {
  source: 'drive' | 'default';
  set: 'drive' | 'constable2024' | 'si2024' | 'constable2024_v2' | 'si2024_v2';
  items: DeclarationItemView[];
}

/** A document of the drive in configuration order (R1-60). It has no key and no link. */
export interface DraftDocument {
  /** `document.<id>`. */
  slot: string;
  label: { en: string; bn: string };
  /** R1-153: a text of the drive file below the label. Absent: the drive has none. */
  caption?: { en: string; bn: string };
  /** R1-169: a second text. Absent: the saved answers do not meet its condition. */
  note?: { en: string; bn: string };
  /** R1-153: the ids of the form fields that the candidate types for this document. */
  details?: string[];
  /** The saved answers require it now. */
  needed: boolean;
  /** The condition of the drive file as JSON, or null (needed for each applicant). */
  requiredIf: Readonly<Record<string, unknown>> | null;
  limits: SlotLimits;
}

/** The edit after the submit (R1-97, owner answer Q10): what this candidate can change, and when. */
export interface DraftEditWindow {
  /** The first and the last moment, as written in the drive file (IST). */
  opensAt: string;
  closesAt: string;
  /** The number of edits that the server permits. After the submit: the edits that are left. */
  maxEdits: number;
  /** The visible form fields that the candidate can change, in the order of the form. */
  fields: string[];
}

/** The answer of the draft routes. */
export interface DraftView {
  driveCode: string;
  configVersion: number;
  version: number;
  state: 'draft' | 'submitted';
  /** null for a draft. */
  applicationNo: string | null;
  /** ISO. null for a draft. */
  submittedAt: string | null;
  /** The place of the declaration. null for a draft. */
  place: string | null;
  /** The payment state of the application row (R1-69). null for a draft. */
  paymentState: PaymentState | null;
  names: { en: string; bn: string };
  advertisementNo: string;
  window: 'open' | 'upcoming' | 'closed';
  closesAt: string;
  /** null: the candidate can change nothing after the submit, or (after the submit) nothing more. */
  editWindow: DraftEditWindow | null;
  savedAt: string | null;
  form: FormModel;
  values: DraftValues;
  fromProfile: string[];
  allowedOptions: Record<string, string[]>;
  visibleFields: string[];
  sections: { id: string; state: SectionState }[];
  eligibility: { overall: 'eligible' | 'not_eligible' | 'unknown'; rules: DraftRuleItem[] };
  fee: { onlinePaise: number } | null;
  uploads: UploadFacts;
  files: DraftFile[];
  /** The names of the profile for the preview (P14). */
  applicant: { name: string; fatherName: string | null; motherName: string | null };
  /** The profile snapshot for the preview group "From your profile" and the profile boxes
   *  (R1-61 P12). */
  profile: DraftProfile;
  checklist: ChecklistItem[];
  declaration: DeclarationView;
  /** The stored upload declarations (R1-60, lead decision L3). */
  declarations: DraftDeclarations;
  /** Each document of the drive (R1-60). */
  documents: DraftDocument[];
  /** The name of the account (R1-60, planner decision P5). */
  applicantName: string;
  /** R1-152: each year field of the form with the year of the profile, also when the field is
   *  hidden now. null: the profile has no such level. Absent: no year field, or a submitted
   *  application. */
  examYears?: Record<string, number | null>;
  /** R1-153: the latest date (`YYYY-MM-DD`) that a field with `notFuture` accepts at the time of
   *  the read. Absent: a view with no time (the PDF job), or an API of before R1-153. */
  latestDay?: string;
  /** R1-153: the draft PDF is necessary before the submit. `fallback`: the candidate can check the
   *  preview page instead when no PDF can be made. Absent: not necessary, or a submitted
   *  application. */
  draftPdf?: { fallback: boolean };
  /** R1-147: true when the profile changed after the start of the draft. Else no key; a submitted
   *  application never has it. */
  profileChanged?: boolean;
  /** R1-147: true when the candidate saved an edit of the submitted application. Else no key. */
  edited?: boolean;
}
