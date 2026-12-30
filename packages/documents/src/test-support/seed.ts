// The fixtures of the tests of @prb/documents and of its users: the views of the submitted
// applications A1 and A10 and the seed of a submitted application (the "Test world" of the R1-17
// plan). The values are synthetic.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  applicationColumnsOf,
  buildDraftView,
  declarationOf,
  profileFormValues,
  type DraftProfile,
  type DraftValues,
  type DraftView,
} from '@prb/application';
import { loadDriveConfigText } from '@prb/drives';
import { newObjectKey, type FileStore } from '@prb/files';
import { J } from '@prb/files/test-support';
import { seedCandidateAccount, type AuditWorld } from '@prb/test-world';

/** T1 of the plan: the time of the submit. */
export const T1 = new Date('2024-03-10T06:30:00.000Z');

/** The drive file of the fixtures. */
export const SEED_DRIVE_FILE = new URL('../../../../drives/wbp_cons_2024/v1.json', import.meta.url);

function loadSeedDrive() {
  const result = loadDriveConfigText(readFileSync(SEED_DRIVE_FILE, 'utf8'));
  if (!result.ok) throw new Error('the seed drive does not load');
  return { facts: result.facts, rules: result.rules };
}

interface SeedCandidate {
  gender: 'male' | 'female';
  applicant: { name: string; fatherName: string | null; motherName: string | null };
  submitted: { applicationNo: string; submittedAt: Date; place: string };
}

// The profile of the view (R1-61 P12): the synthetic profile of the candidate, without the keys of
// R1-61 (a snapshot stored before R1-61 reads them as null).
function draftProfileOf(candidate: SeedCandidate): DraftProfile {
  return {
    personal: {
      name: candidate.applicant.name,
      dateOfBirth: '1995-06-15',
      fatherName: candidate.applicant.fatherName,
      motherName: candidate.applicant.motherName,
      gender: candidate.gender,
      category: 'UR',
      maritalStatus: null,
      husbandName: null,
      religion: null,
      religionOther: null,
      community: null,
      obcCommunity: null,
    },
    contact: { mobile: '9876610001', email: 'candidate@example.test' },
    address: null,
    education: [],
    languages: [],
  };
}

function viewOf(candidate: SeedCandidate): DraftView {
  const { facts, rules } = loadSeedDrive();
  const profile = profileFormValues(
    {
      dateOfBirth: '1995-06-15',
      gender: candidate.gender,
      category: 'UR',
      permanentStateCode: 'IN-WB',
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
    },
    rules,
  );
  return buildDraftView({
    facts,
    rules,
    window: 'open',
    draft: {
      version: 5,
      fieldValues: {
        ...profile.values,
        service_group: 'N',
        nco: false,
        msp: false,
        class_x_year: 2011,
        hs_passed: true,
        hs_year: 2013,
      },
      savedSections: ['personal', 'service', 'education'],
      updatedAt: T1,
      declarations: {},
    },
    profile,
    birthDate: '1995-06-15',
    files: [],
    applicant: candidate.applicant,
    draftProfile: draftProfileOf(candidate),
    submitted: { ...candidate.submitted, paymentState: 'not_required' },
    applicantName: candidate.applicant.name,
  });
}

/** A1: ANANYA MONDAL, WC24000001, Kolkata (language en). */
export function viewA1(): DraftView {
  return viewOf({
    gender: 'female',
    applicant: { name: 'ANANYA MONDAL', fatherName: 'SUBHAS MONDAL', motherName: null },
    submitted: { applicationNo: 'WC24000001', submittedAt: T1, place: 'Kolkata' },
  });
}

/** A10: রাহুল মণ্ডল, WC24000002, কলকাতা (language bn). */
export function viewA10(): DraftView {
  return viewOf({
    gender: 'male',
    applicant: { name: 'রাহুল মণ্ডল', fatherName: 'সুভাষ মণ্ডল', motherName: null },
    submitted: { applicationNo: 'WC24000002', submittedAt: T1, place: 'কলকাতা' },
  });
}

/** A test world for seedSubmittedApplication: the PostgreSQL world and a store with root keys. */
export interface SeedWorld {
  audit: AuditWorld;
  /** A store with the root keys (it can put each key). */
  store: FileStore;
}

/** The candidate of a seed (the "Test world" values of the plan). */
export interface SeedPerson {
  name: string;
  fatherName: string | null;
  motherName: string | null;
  /** The gender of the account and of the default snapshot. */
  gender: string;
  mobile: string;
  email: string;
  applicationNo: string;
  place: string;
  language: 'en' | 'bn';
}

export const A1: SeedPerson = {
  name: 'ANANYA MONDAL',
  fatherName: 'SUBHAS MONDAL',
  motherName: null,
  gender: 'female',
  mobile: '9876610001',
  email: 'ananya@example.test',
  applicationNo: 'WC24000001',
  place: 'Kolkata',
  language: 'en',
};

export const A10: SeedPerson = {
  name: 'রাহুল মণ্ডল',
  fatherName: 'সুভাষ মণ্ডল',
  motherName: null,
  gender: 'male',
  mobile: '9876610010',
  email: 'rahul10@example.test',
  applicationNo: 'WC24000002',
  place: 'কলকাতা',
  language: 'bn',
};

export const A11: SeedPerson = {
  name: 'SUMAN ROY',
  fatherName: 'BIKASH ROY',
  motherName: null,
  gender: 'male',
  mobile: '9876610011',
  email: '',
  applicationNo: 'WC24000003',
  place: 'Howrah',
  language: 'en',
};

export interface SeedOptions {
  candidate: SeedPerson;
  /** Default drive_a. */
  driveCode?: string;
  /** The value of payment_state. Default 'pending' (the submit of R1-16). */
  paymentState?: string;
  /** Default T1. */
  submittedAt?: Date;
  /** The print state of the 2 file rows. Default 'made' (with a print object). */
  printState?: 'none' | 'made' | 'skipped' | 'failed';
  /** The version of the drive file of the application. Default 1. */
  configVersion?: number;
  /** Changes the drive file of the version (for example `templates`). */
  edit?: (config: Record<string, unknown>) => void;
  /** The drive file. Default SEED_DRIVE_FILE. */
  driveFile?: URL;
  /** The profile snapshot (without profileVersion). Default: the fixed snapshot of R1-17. */
  profile?: DraftProfile;
  /** The form values over the profile values. Default: the 6 fixed values of R1-17. */
  values?: DraftValues;
  /** R1-153: the slots of the checked document files. Default: none. */
  documentSlots?: readonly string[];
}

/** The 6 fixed form values of a seed with no option `values`. */
const SEED_VALUES: Readonly<DraftValues> = {
  service_group: 'N',
  nco: false,
  msp: false,
  class_x_year: 2011,
  hs_passed: true,
  hs_year: 2013,
};

/** The 4 objects of the 2 image rows of a seed. */
export interface SeedImages {
  photo: { original: Uint8Array; print: Uint8Array };
  signature: { original: Uint8Array; print: Uint8Array };
}

/** The image bytes of a seed: the checked originals and their print copies (other bytes). */
export function seedImages(): SeedImages {
  return {
    photo: { original: J(138, 177, 20480, 1), print: J(138, 177, 15360, 2) },
    signature: { original: J(350, 90, 10240, 3), print: J(350, 90, 8192, 4) },
  };
}

function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

/** Records the version of the drive file once (the SQL of seedVersion of the API tests). */
async function seedDriveVersion(world: SeedWorld, options: SeedOptions, driveCode: string) {
  const version = options.configVersion ?? 1;
  const file = options.driveFile ?? SEED_DRIVE_FILE;
  const config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  config.driveCode = driveCode;
  config.version = version;
  const rules = config.rules as Record<string, unknown>;
  rules.version = `${driveCode}.v${String(version)}`;
  options.edit?.(config);
  const loaded = loadDriveConfigText(JSON.stringify(config));
  if (!loaded.ok) throw new Error('the seed drive file does not load');
  await world.audit.guardOff('prb_central', (client) =>
    client.query(
      'insert into public.drive_config_version (drive_code, version, content_hash, content, rules_version) values ($1, $2, $3, $4, $5) on conflict do nothing',
      [driveCode, version, loaded.contentHash, loaded.canonicalText, rules.version],
    ),
  );
  return { facts: loaded.facts, rules: loaded.rules, version, rulesVersion: String(rules.version) };
}

/**
 * Inserts the account, the drive version, the 2 file rows and objects, and the submitted
 * application row of a test (as the superuser; a test setup, no audit row).
 */
export async function seedSubmittedApplication(
  world: SeedWorld,
  options: SeedOptions,
): Promise<{ applicationId: string; candidateId: string }> {
  const driveCode = options.driveCode ?? 'drive_a';
  const database = `prb_drive_${driveCode}`;
  const { candidate } = options;
  const { facts, rules, version, rulesVersion } = await seedDriveVersion(world, options, driveCode);
  const dateOfBirth = options.profile?.personal.dateOfBirth ?? '1995-06-15';
  const account = await seedCandidateAccount(world.audit, {
    mobile: candidate.mobile,
    email: candidate.email,
    name: candidate.name,
    dateOfBirth,
  });
  const candidateId = account.id;

  const printState = options.printState ?? 'made';
  const images = seedImages();
  for (const slot of ['photo', 'signature'] as const) {
    const { original, print } = images[slot];
    const key = newObjectKey(driveCode);
    const uploadId = key.slice(-26);
    await world.store.put(key, original, 'image/jpeg');
    const printKey = printState === 'made' ? `print/${driveCode}/${uploadId}` : null;
    if (printKey !== null) await world.store.put(printKey, print, 'image/jpeg');
    await world.audit.guardOff(database, (client) =>
      client.query(
        "insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, issued_at, checked_at, print_key, print_size_bytes, print_sha256, print_state) values ($1, $2, $3, $4, 'image/jpeg', $5, $6, $7, 'checked', now(), now(), $8, $9, $10, $11)",
        [
          candidateId,
          uploadId,
          slot,
          key,
          original.length,
          sha256(original),
          version,
          printKey,
          printKey === null ? null : print.length,
          printKey === null ? null : sha256(print),
          printState,
        ],
      ),
    );
  }

  for (const [index, slot] of (options.documentSlots ?? []).entries()) {
    const key = newObjectKey(driveCode);
    await world.audit.guardOff(database, (client) =>
      client.query(
        "insert into application_file (candidate_id, upload_id, slot, object_key, content_type, size_bytes, sha256, config_version, state, issued_at, checked_at) values ($1, $2, $3, $4, 'application/pdf', 1000, $5, $6, 'checked', now(), now())",
        [candidateId, key.slice(-26), slot, key, sha256(new Uint8Array([index])), version],
      ),
    );
  }

  const profileFacts = {
    dateOfBirth,
    gender: options.profile?.personal.gender ?? candidate.gender,
    category: options.profile?.personal.category ?? 'UR',
    permanentStateCode: options.profile?.address?.permanent.state.code ?? 'IN-WB',
    permanentDistrictCode: options.profile?.address?.permanent.district?.code ?? null,
    permanentSubdivisionCode: options.profile?.address?.permanent.subdivision?.code ?? null,
  };
  const profile = profileFormValues(profileFacts, rules);
  const effective = { ...profile.values, ...(options.values ?? SEED_VALUES) };
  const columns = applicationColumnsOf(rules, effective, {
    code: 'no_fee_rule',
    params: {},
  });
  const declarationView = declarationOf(facts, rules);
  const submittedAt = options.submittedAt ?? T1;
  const paymentState = options.paymentState ?? 'pending';
  const master = (code: string, nameEn: string, nameBn: string) => ({
    code,
    nameEn,
    nameBn,
    active: true,
  });
  const permanent = {
    state: master('IN-WB', 'West Bengal', 'পশ্চিমবঙ্গ'),
    line: 'Synthetic address line',
    district: null,
    districtName: null,
    subdivision: null,
    policeStation: null,
    policeStationName: null,
    postOffice: 'Synthetic PO',
    pinCode: '700001',
    railwayStation: 'Synthetic',
  };
  // The fixed snapshot of R1-17 has no key of R1-61 (a snapshot stored before R1-61).
  const fixedSnapshot = {
    profileVersion: 1,
    personal: {
      name: candidate.name,
      dateOfBirth: '1995-06-15',
      fatherName: candidate.fatherName,
      motherName: candidate.motherName,
      gender: candidate.gender,
      category: 'UR',
    },
    contact: { mobile: candidate.mobile, email: candidate.email },
    address: { permanent, communicationSameAsPermanent: true, communication: null },
    education: [],
    languages: [],
  };
  const snapshot =
    options.profile === undefined ? fixedSnapshot : { profileVersion: 1, ...options.profile };
  const declaration = {
    source: declarationView.source,
    set: declarationView.set,
    itemIds: declarationView.items.map((item) => item.id),
    language: candidate.language,
    tickedAt: submittedAt.toISOString(),
  };
  const result = await world.audit.guardOff(database, (client) =>
    client.query(
      "insert into application (application_no, name, dob, gender, caste, domicile_state, post, post_preferences, payment_state, extra_fields, candidate_id, state, config_version, rules_version, profile_snapshot, place, declaration, checklist, declarations, submitted_at, fee) values ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, 'submitted', $12, $13, $14::jsonb, $15, $16::jsonb, '[]'::jsonb, '{}'::jsonb, $17, $18::numeric) returning id::text as id",
      [
        candidate.applicationNo,
        candidate.name,
        columns.dob,
        columns.gender,
        columns.caste,
        columns.domicileState,
        columns.post,
        columns.postPreferences,
        paymentState,
        JSON.stringify(columns.extraFields),
        candidateId,
        version,
        rulesVersion,
        JSON.stringify(snapshot),
        candidate.place,
        JSON.stringify(declaration),
        submittedAt,
        // R1-69 check application_fee_payment_check: the fee is 0 exactly for 'not_required'.
        paymentState === 'not_required' ? '0' : null,
      ],
    ),
  );
  const row = (result.rows as { id: string }[])[0];
  if (row === undefined) throw new Error('seed_failed');
  return { applicationId: row.id, candidateId };
}
