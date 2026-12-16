// The fixtures of the tests of @prb/documents and of its users: the views of the submitted
// applications A1 and A10 (the "Test world" of the R1-17 plan). The values are synthetic.
import { readFileSync } from 'node:fs';
import { buildDraftView, profileFormValues, type DraftView } from '@prb/application';
import { loadDriveConfigText } from '@prb/drives';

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

function viewOf(candidate: SeedCandidate): DraftView {
  const { facts, rules } = loadSeedDrive();
  const profile = profileFormValues(
    {
      dateOfBirth: '1995-06-15',
      gender: candidate.gender,
      category: 'UR',
      permanentStateCode: 'IN-WB',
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
    submitted: candidate.submitted,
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
