// R1-153: the test drive DRV_DOCS with the table "Documents submitted" in the application PDF, and
// its candidates. The values are synthetic. The drive edit is a copy of
// packages/drives/test/support/documents-table.ts.
import type { DraftValues } from '@prb/application';
import { E1, withValues } from './efr-seed.js';
import { F4, type LegacyCandidate } from './legacy-seed.js';

const TWO_LANGUAGES = (en: string) => ({ en, bn: 'পরীক্ষা' });

/** The 7 certificates that a candidate with `all_certificates` uploads. */
const MANY = [
  'Income and Asset Certificate for EWS (Annexure-C, Government of West Bengal)',
  'Certificate of the National Cadet Corps of the candidate',
  'Discharge certificate of an Agniveer (Ministry of Defence, Government of India)',
  'Certificate of a meritorious sports person from the competent authority',
  'Certificate of the computer course of a recognised institute',
  'No objection certificate of the present employer of the candidate',
  'Domicile certificate of the State of West Bengal',
];

/**
 * R1-153: the EFR test drive with 12 documents: 2 with no details, 9 certificates with 3 details and
 * the driving licence with its number. An ST candidate with all certificates and a licence uploads
 * 11 of them. The form asks 2 examinations.
 */
export function documentsDriveEdit(limits = { number: 30, authority: 60 }) {
  return (config: Record<string, unknown>): void => {
    const rules = config.rules as {
      form: { sections: object[]; fields: Record<string, unknown>[] };
      documents: Record<string, unknown>[];
    };
    const { form } = rules;
    // A new drive file says "Unreserved (UR)".
    const category = form.fields.find((field) => field.id === 'category') as
      { options: { code: string; label: object }[] } | undefined;
    for (const option of category?.options ?? []) {
      if (option.code === 'G') option.label = TWO_LANGUAGES('Unreserved (UR)');
    }
    form.sections.push({ id: 'certificates', title: TWO_LANGUAGES('Certificate details') });
    form.fields.push({
      id: 'all_certificates',
      section: 'service',
      type: 'yes_no',
      label: TWO_LANGUAGES('Do you have all certificates?'),
      required: false,
    });
    const certificate = (id: string, name: string, needed: Record<string, unknown>) => {
      const field = { section: 'certificates', required: true, showIf: needed };
      form.fields.push(
        { ...field, id: `${id}_no`, type: 'text', maxLength: limits.number },
        { ...field, id: `${id}_date`, type: 'date', notFuture: true },
        { ...field, id: `${id}_authority`, type: 'text', maxLength: limits.authority },
      );
      for (const item of form.fields.slice(-3)) item.label = TWO_LANGUAGES(`${id} detail`);
      const details = [`${id}_no`, `${id}_date`, `${id}_authority`];
      return { id, label: TWO_LANGUAGES(name), requiredIf: needed, details };
    };
    const ofCategory = (code: string) => ({ op: 'in', field: 'category', values: [code] });
    const all = { op: 'is_true', field: 'all_certificates' };
    rules.documents = [
      { id: 'madhyamik', label: TWO_LANGUAGES('Madhyamik admit card or certificate') },
      { id: 'mark_sheet', label: TWO_LANGUAGES('Madhyamik mark sheet') },
      certificate('sc', 'SC certificate', ofCategory('C')),
      certificate('st', 'ST certificate', ofCategory('T')),
      ...MANY.map((name, index) => certificate(`more_${String(index + 1)}`, name, all)),
      {
        id: 'licence',
        label: TWO_LANGUAGES('Driving licence'),
        requiredIf: { op: 'is_true', field: 'driving_licence' },
        details: ['driving_licence_no'],
      },
    ];
    // The table prints the number of the licence, so no line of the form names it.
    const licence = form.fields.find((field) => field.id === 'driving_licence_no');
    if (licence !== undefined) licence.section = 'certificates';
    const pdf = config.pdf as { examinations: string[]; lines: { field: string }[] };
    pdf.examinations = ['madhyamik', 'higher_secondary'];
    pdf.lines = pdf.lines.filter((line) => line.field !== 'driving_licence_no');
  };
}

/** The slots of all documents of the drive. */
export const DOCS_SLOTS: readonly string[] = [
  'document.madhyamik',
  'document.mark_sheet',
  'document.sc',
  'document.st',
  ...MANY.map((_name, index) => `document.more_${String(index + 1)}`),
  'document.licence',
];

const EDUCATION_2 = [
  ...E1.profile.education,
  {
    level: 'higher_secondary',
    board: 'WBCHSE',
    year: 2021,
    rollNumber: null,
    marks: 58,
    grade: null,
  },
];

/** D1: E1 with 2 examinations, an ST certificate and a driving licence: 4 rows. */
export const D1: LegacyCandidate = withValues(
  { ...E1, profile: { ...E1.profile, education: EDUCATION_2 } },
  { st_no: 'TEST/ST/0042', st_date: '2024-02-09', st_authority: 'SDO, Testpur' },
);

/** D_MIN: the smallest application: 2 rows with no details. */
export const D_MIN: LegacyCandidate = withValues(
  {
    ...D1,
    applicationNo: 'EF27000021',
    profile: { ...D1.profile, personal: { ...D1.profile.personal, category: 'UR' } },
  },
  {
    st_no: undefined,
    st_date: undefined,
    st_authority: undefined,
    driving_licence: false,
    driving_licence_no: undefined,
    driving_licence_valid_to: undefined,
  },
);

/** A text of `count` code points of the pattern, with no space at its ends. */
function filled(pattern: string, count: number): string {
  const text = Array.from(pattern.repeat(Math.ceil(count / Array.from(pattern).length) + 1));
  const cut = text.slice(0, count);
  if (cut.at(-1) === ' ') cut[count - 1] = text[0] ?? 'X';
  return cut.join('');
}

/** The largest application: 11 rows, and each text at its limit, made of the pattern. */
export function largestOf(pattern: string): LegacyCandidate {
  const of = (count: number) => filled(pattern, count);
  const address = F4.profile.address;
  if (address === null) throw new Error('no address');
  const long = {
    ...address.permanent,
    line: of(200),
    district: null,
    districtName: of(100),
    policeStation: null,
    policeStationName: of(100),
    postOffice: of(100),
    railwayStation: of(100),
  };
  const certificates = ['st', ...MANY.map((_name, index) => `more_${String(index + 1)}`)];
  const values: DraftValues = {
    all_certificates: true,
    driving_licence_no: of(20),
    village_bn: of(100),
  };
  certificates.forEach((id, index) => {
    // A number of its own for each row: a test counts it in the PDF.
    values[`${id}_no`] = of(28) + String(index + 10);
    values[`${id}_date`] = '2024-02-09';
    values[`${id}_authority`] = of(60);
  });
  return withValues(
    {
      ...D1,
      applicationNo: 'EF27000022',
      paymentState: 'paid',
      place: of(50),
      profile: {
        ...D1.profile,
        personal: {
          ...D1.profile.personal,
          name: of(100),
          fatherName: of(100),
          motherName: of(100),
          maritalStatus: 'married',
          husbandName: of(45),
          religion: 'other',
          religionOther: of(30),
        },
        contact: { mobile: '9876500012', email: `${'w'.repeat(240)}@example.test` },
        address: { permanent: long, communicationSameAsPermanent: false, communication: long },
        education: EDUCATION_2.map((row) => ({
          ...row,
          board: of(200),
          marks: 100,
          grade: of(10),
        })),
        languages: F4.profile.languages,
      },
    },
    values,
  );
}
