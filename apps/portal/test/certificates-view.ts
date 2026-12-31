// The view of a draft of the test drive `cert_test` of @prb/drives (R1-153): each certificate has 3
// details, and the OBC certificate of before 2026-01-01 needs the renewed certificate. The candidate
// is invented.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  buildDraftView,
  profileFormValues,
  type DraftValues,
  type DraftView,
} from '@prb/application';
import { loadDriveConfigText } from '@prb/drives';
import { declaredBoth, profileOf } from './apply-fixtures.js';

const loaded = loadDriveConfigText(
  readFileSync(
    join(process.cwd(), '../../packages/drives/test/fixtures/cert_test/v1.json'),
    'utf8',
  ),
);
if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors));
const DRIVE = { facts: loaded.facts, rules: loaded.rules };

/** The 3 details of the certificate with the issue date. */
export function detailsOf(id: string, date: string): Record<string, string> {
  return {
    [`${id}_no`]: `TEST/${id}/1`,
    [`${id}_date`]: date,
    [`${id}_authority`]: 'Test Office',
  };
}

export interface ViewOptions {
  now?: string;
  window?: DraftView['window'];
  submitted?: boolean;
  version?: number;
  /** The slots with a checked file. */
  files?: readonly string[];
}

/** A draft of a candidate of the category (`UR`, `SC`, `ST`, `OBC`, `EWS`) with the answers. */
export function certificateView(
  category: string,
  answers: DraftValues = {},
  options: ViewOptions = {},
): DraftView {
  const profile = profileFormValues(
    {
      dateOfBirth: '2002-05-17',
      gender: 'female',
      category,
      permanentStateCode: 'IN-WB',
      permanentDistrictCode: null,
      permanentSubdivisionCode: null,
    },
    DRIVE.rules,
  );
  const now = new Date(options.now ?? '2026-12-30T06:00:00.000Z');
  const view = buildDraftView({
    ...DRIVE,
    window: options.window ?? 'open',
    draft: {
      version: options.version ?? 2,
      fieldValues: { ...profile.values, driving_licence: false, ...answers },
      savedSections: ['personal', 'certificates'],
      updatedAt: now,
      declarations: declaredBoth(),
    },
    profile,
    birthDate: '2002-05-17',
    files: [],
    applicant: { name: 'ANANYA MONDAL', fatherName: null, motherName: null },
    draftProfile: profileOf(),
    applicantName: 'ANANYA MONDAL',
    now,
    ...(options.submitted === true
      ? {
          submitted: {
            applicationNo: 'CT26000001',
            submittedAt: now,
            place: 'Kolkata',
            paymentState: 'not_required' as const,
            editsLeft: 2,
          },
        }
      : {}),
  });
  const checked = options.files ?? [];
  return {
    ...view,
    files: view.files.map((file) =>
      checked.includes(file.slot)
        ? {
            ...file,
            state: 'checked' as const,
            sizeBytes: 122_880,
            contentType: file.slot.startsWith('document.') ? 'application/pdf' : 'image/jpeg',
            checkedAt: '2026-12-30T05:00:00.000Z',
          }
        : file,
    ),
  };
}

/** Each slot of the files of the view. */
export function slotsOf(view: DraftView): string[] {
  return view.files.map((file) => file.slot);
}
