// The document model of the legacy application form (R1-76): the texts, the security marks and the
// look classes of the template application_pdf_legacy, made from the view of the submitted
// application. The form is in English only (lead decision L10). The function never logs; an error
// holds a code and a field name, never a value.
import type { DeclarationView, DraftAddress, DraftView } from '@prb/application';
import { t, type MessageKey } from '@prb/ui/text';
import { labelsOf } from '../labels.js';
import { declarationText } from '../model.js';
import { code39Bars } from './code39.js';
import { ewsTextOf, legacyCodeOf } from './codes.js';
import { LegacyFormError } from './errors.js';
import { barcodeTextOf, checksumMessageOf, checksumOf, watermarkOf } from './marks.js';

// The field IDs of the drive forms: the names of STANDARD_FIELDS of @prb/eligibility and of the
// drive files of 2024. @prb/documents has no dependency on @prb/eligibility, so the names are text
// here.
const FIELD = {
  post: 'post_option',
  gender: 'gender',
  category: 'category',
  ews: 'ews',
  serviceGroup: 'service_group',
  serviceYears: 'service_years',
  serviceMonths: 'service_months',
  serviceDays: 'service_days',
  msp: 'msp',
  mspArea: 'msp_area',
  mspDiscipline: 'msp_discipline',
  mspFrom: 'msp_from',
  mspTo: 'msp_to',
  nco: 'nco',
  ncoRegistrationNo: 'nco_registration_no',
  govtEmployed: 'govt_employed',
  govtOrganisation: 'govt_organisation',
  criminalCase: 'criminal_case',
  classXYear: 'class_x_year',
  hsYear: 'hs_year',
  graduationYear: 'graduation_year',
} as const;

export interface LegacyModelOptions {
  /** `facts.formTitle?.en` of the drive version. */
  formTitle: string | undefined;
  /** APPLICATION_PDF_CHECKSUM_KEY. */
  checksumKey: string;
  /**
   * R1-22 Q13 (b): the time of the edit of the PDF (application_edit.edited_at of the edit number
   * that the job read). Absent for the PDF of the submit (edit_no 0): the model has no `edited`.
   */
  editedAt?: Date | undefined;
}

/** The count of the watermark tiles of each page (planner decision P6: 4 columns, 12 rows). */
export const WATERMARK_TILES = 48;

/** The font size class of a page (planner decision P8). */
export type LegacyFit = 'f0' | 'f1' | 'f2';

export interface LegacyApplicationDocumentModel {
  label: Record<string, string>;
  application_no: string;
  name: string;
  father_name: string;
  mother_name: string;
  place: string;
  form_title: string;
  post: string;
  checksum: string;
  gender_text: string;
  category_text: string;
  ews_text: string;
  date_of_birth: string;
  marital_status: string;
  husband_name: string;
  service_text: string;
  service_years: string;
  service_months: string;
  service_days: string;
  msp_text: string;
  msp_area: string;
  msp_discipline: string;
  msp_from: string;
  msp_to: string;
  mobile: string;
  email: string;
  class_x_pass: string;
  exempted_text: string;
  nco_registration_no: string;
  languages_text: string;
  community: string;
  religion: string;
  employed_text: string;
  organisation: string;
  criminal_text: string;
  fee_application: string;
  fee_bank: string;
  fee_processing: string;
  fee_total: string;
  submitted_at: string;
  fit_page_1: LegacyFit;
  fit_page_2: LegacyFit;
  /** WATERMARK_TILES items, each with the watermark text. */
  watermark_tiles: { text: string }[];
  barcode_page_1: { cls: string }[];
  barcode_page_2: { cls: string }[];
  /** 2 items: the mailing address, then the permanent address. */
  addresses: {
    title: string;
    line: string;
    post_office: string;
    police_station: string;
    district: string;
    pin: string;
    state: string;
    railway_station: string;
  }[];
  /** 4 items: Madhyamik, Higher Secondary, Graduation, Post Graduation. */
  education_rows: { examination: string; year: string; board: string; marks: string }[];
  legacy_declarations: { number: string; text: string; mark: 'plain' | 'struck' }[];
  /** R1-22 Q13 (b): 1 item (`dd Mon yyyy HH:mm:ss` of the edit) after an edit; else absent. */
  edited?: { text: string }[];
}

type LegacyAddressItem = LegacyApplicationDocumentModel['addresses'][number];

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** Asia/Kolkata is UTC + 5 h 30 min all the year (no summer time). */
const IST_OFFSET_MS = 330 * 60 * 1000;

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

const MARITAL_TEXTS: Readonly<Record<string, string>> = {
  unmarried: 'Un-Married',
  married: 'Married',
};

const LANGUAGE_KEYS: Readonly<Record<string, MessageKey>> = {
  bengali: 'profile.language.bengali',
  nepali: 'profile.language.nepali',
};

const COMMUNITY_KEYS: Readonly<Record<string, MessageKey>> = {
  rajbansi: 'profile.community.rajbansi',
  garwali: 'profile.community.garwali',
  gorkha: 'profile.community.gorkha',
};

const RELIGION_KEYS: Readonly<Record<string, MessageKey>> = {
  hinduism: 'profile.religion.hinduism',
  islam: 'profile.religion.islam',
  christianity: 'profile.religion.christianity',
  sikhism: 'profile.religion.sikhism',
  jainism: 'profile.religion.jainism',
  buddhism: 'profile.religion.buddhism',
  jewish: 'profile.religion.jewish',
  other: 'profile.religion.other',
};

/** The language ability that the form prints (gap 6 of the plan). */
const READ_WRITE_SPEAK = 'read_write_speak';

/** The rows of the education table: the title, the profile level and the year field. */
const EDUCATION: readonly { examination: string; level: string; yearField: string | null }[] = [
  { examination: 'Madhyamik (Class X)', level: 'madhyamik', yearField: FIELD.classXYear },
  { examination: 'Higher Secondary (10+2)', level: 'higher_secondary', yearField: FIELD.hsYear },
  { examination: 'Graduation', level: 'graduation', yearField: FIELD.graduationYear },
  { examination: 'Post Graduation', level: 'post_graduation', yearField: null },
];

/** The default declaration sets whose item `e` is the No Objection Certificate item (P11). */
const NOC_SETS: readonly DeclarationView['set'][] = [
  'constable2024',
  'constable2024_v2',
  'si2024',
  'si2024_v2',
];
const NOC_ITEM = 'e';

const ROMAN = [
  'i',
  'ii',
  'iii',
  'iv',
  'v',
  'vi',
  'vii',
  'viii',
  'ix',
  'x',
  'xi',
  'xii',
  'xiii',
  'xiv',
  'xv',
  'xvi',
  'xvii',
  'xviii',
  'xix',
  'xx',
] as const;

// The limits of the load of a page (planner decision P8): the largest load of f0 and of f1, and
// the largest load of page 2. The page 2 limits were set with a real Chromium (R1-76, Task 7): the
// 5 texts of the default set constable2024_v2 have 950 code points, and at each limit the page
// keeps its text above the footer.
const PAGE_1_LIMITS = { f0: 400, f1: 800 } as const;
const PAGE_2_LIMITS = { f0: 1300, f1: 1800, max: 3000 } as const;

// Each declaration item starts a new line: its load is its count of code points, rounded up to
// whole lines of DECLARATION_LINE code points (a full line of the page at 9.5 pt).
const DECLARATION_LINE = 100;

const ZERO_FEE = 'Rs. 0.00';

/** `72.00 / A`, `72.50 / `, ` / B+`, `/`. */
export function marksTextOf(marks: number | null, grade: string | null): string {
  const marksText = marks === null ? '' : marks.toFixed(2);
  const gradeText = grade ?? '';
  if (marksText === '' && gradeText === '') return '/';
  return `${marksText} / ${gradeText}`;
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}

/**
 * `dd Mon yyyy HH:mm:ss` in Asia/Kolkata (UTC + 5 h 30 min), Latin digits, English month.
 * Throws LegacyFormError('date_invalid', field) for a time that is not valid (default field
 * 'submittedAt').
 */
export function legacyDateTimeOf(instant: string | Date, field = 'submittedAt'): string {
  const time = new Date(instant).getTime();
  if (Number.isNaN(time)) throw new LegacyFormError('date_invalid', field);
  const ist = new Date(time + IST_OFFSET_MS);
  return (
    `${two(ist.getUTCDate())} ${MONTHS[ist.getUTCMonth()] ?? ''} ${String(ist.getUTCFullYear())} ` +
    `${two(ist.getUTCHours())}:${two(ist.getUTCMinutes())}:${two(ist.getUTCSeconds())}`
  );
}

/** `dd/mm/yyyy` of a `YYYY-MM-DD` text; '' for no value; another text prints as stored. */
function dateText(value: unknown): string {
  if (typeof value !== 'string') return '';
  const match = DATE.exec(value);
  if (match === null) return value;
  const [, year = '', month = '', day = ''] = match;
  return `${day}/${month}/${year}`;
}

/** `unmarried` gives `Un-Married`, `married` gives `Married`, null gives ''; another code as stored. */
function maritalTextOf(code: string | null): string {
  if (code === null) return '';
  return Object.hasOwn(MARITAL_TEXTS, code) ? (MARITAL_TEXTS[code] ?? code) : code;
}

function textOf(table: Readonly<Record<string, MessageKey>>, code: string | null): string {
  if (code === null || !Object.hasOwn(table, code)) return '';
  const key = table[code];
  return key === undefined ? '' : t('en', key);
}

/** The count of lines of DECLARATION_LINE code points of a text (1 or more). */
function linesOf(text: string): number {
  return Math.max(1, Math.ceil(Array.from(text).length / DECLARATION_LINE));
}

/** The count of code points of the texts. */
function loadOf(texts: readonly string[]): number {
  return texts.reduce((sum, text) => sum + Array.from(text).length, 0);
}

/** The reader of the visible form values of a view. */
function readerOf(view: DraftView) {
  const visible = new Set(view.visibleFields);
  const value = (id: string): unknown =>
    visible.has(id) && Object.hasOwn(view.values, id) ? view.values[id] : undefined;
  const option = (id: string): string => {
    const current = value(id);
    // A stored value is a text, a number or a yes/no value (DraftValue of @prb/application).
    if (
      typeof current !== 'string' &&
      typeof current !== 'number' &&
      typeof current !== 'boolean'
    ) {
      return '';
    }
    if (current === '') return '';
    const field = view.form.fields.find((item) => item.id === id);
    const found =
      field?.type === 'pick_list' ? field.options.find((item) => item.code === current) : undefined;
    return found === undefined ? String(current) : found.label.en;
  };
  const yesNo = (id: string): string => {
    const current = value(id);
    if (current === true) return 'Yes';
    if (current === false) return 'No';
    return '';
  };
  const text = (id: string): string => {
    const current = value(id);
    return typeof current === 'string' ? current : '';
  };
  const twoDigits = (id: string): string => {
    const current = value(id);
    return typeof current === 'number' ? two(current) : '00';
  };
  return { value, option, yesNo, text, twoDigits };
}

function addressItem(title: string, address: DraftAddress | null): LegacyAddressItem {
  if (address === null) {
    return {
      title,
      line: '',
      post_office: '',
      police_station: '',
      district: '',
      pin: '',
      state: '',
      railway_station: '',
    };
  }
  return {
    title,
    line: address.line,
    post_office: address.postOffice,
    police_station: address.policeStation?.nameEn ?? address.policeStationName ?? '',
    district: address.district?.nameEn ?? address.districtName ?? '',
    pin: address.pinCode,
    state: address.state.nameEn,
    railway_station: address.railwayStation,
  };
}

/** The mailing address box, then the permanent address box. */
function addressesOf(view: DraftView): LegacyAddressItem[] {
  const address = view.profile.address;
  const permanent = address?.permanent ?? null;
  const mailing =
    address !== null &&
    address.communication !== null &&
    address.communicationSameAsPermanent !== true
      ? address.communication
      : permanent;
  return [
    addressItem('Complete Mailing Address', mailing),
    addressItem('Permanent Address', permanent),
  ];
}

function feesOf(
  view: DraftView,
): Pick<
  LegacyApplicationDocumentModel,
  'fee_application' | 'fee_bank' | 'fee_processing' | 'fee_total'
> {
  if (view.paymentState === 'not_required') {
    return {
      fee_application: ZERO_FEE,
      fee_bank: ZERO_FEE,
      fee_processing: ZERO_FEE,
      fee_total: ZERO_FEE,
    };
  }
  const fee = view.fee === null ? '' : `Rs. ${(view.fee.onlinePaise / 100).toFixed(2)}`;
  return { fee_application: fee, fee_bank: '', fee_processing: '', fee_total: fee };
}

function fitOf(load: number, limits: { f0: number; f1: number }): LegacyFit {
  if (load <= limits.f0) return 'f0';
  return load <= limits.f1 ? 'f1' : 'f2';
}

/**
 * The model of the legacy form. The view must be a submitted view: else Error('view_not_submitted').
 * Throws LegacyFormError (legacy_code_missing, date_invalid, barcode_text_invalid,
 * checksum_input_invalid, legacy_layout_overflow). It never logs. Always English.
 */
export function legacyDocumentModelOf(
  view: DraftView,
  options: LegacyModelOptions,
): LegacyApplicationDocumentModel {
  if (
    view.state !== 'submitted' ||
    view.applicationNo === null ||
    view.submittedAt === null ||
    view.place === null
  ) {
    throw new Error('view_not_submitted');
  }
  const applicationNo = view.applicationNo;
  const { personal, contact } = view.profile;
  const name = view.applicant.name;
  const dateOfBirth = personal.dateOfBirth;
  const read = readerOf(view);

  // The marks: the codes first, then the watermark, the barcodes and the checksum.
  const gender = legacyCodeOf('gender', read.value(FIELD.gender));
  const category = legacyCodeOf('category', read.value(FIELD.category));
  const serviceGroup = legacyCodeOf('serviceGroup', read.value(FIELD.serviceGroup));
  const watermark = watermarkOf({ name, category, dateOfBirth, serviceGroup });
  const barcode = (page: number) =>
    code39Bars(barcodeTextOf({ applicationNo, gender, category, dateOfBirth, page }));
  const barcodePage1 = barcode(1);
  const barcodePage2 = barcode(2);
  const checksum = checksumOf(
    options.checksumKey,
    checksumMessageOf({
      applicationNo,
      name,
      dateOfBirth,
      mobile: contact.mobile,
      category,
      gender,
    }),
  );

  const post = read.option(FIELD.post) || view.names.en;
  const fatherName = view.applicant.fatherName ?? '';
  const motherName = view.applicant.motherName ?? '';
  const husbandName = personal.husbandName ?? '';
  const addresses = addressesOf(view);

  const education = view.profile.education;
  const educationRows = EDUCATION.map((row) => {
    const found = education.find((item) => item.level === row.level);
    if (found !== undefined) {
      return {
        examination: row.examination,
        year: String(found.year).padStart(4, '0'),
        board: found.board,
        marks: marksTextOf(found.marks, found.grade),
      };
    }
    const year = row.yearField === null ? undefined : read.value(row.yearField);
    return {
      examination: row.examination,
      year: typeof year === 'number' ? String(year) : '',
      board: '',
      marks: '/',
    };
  });
  const classXPass =
    education.some((item) => item.level === 'madhyamik') ||
    typeof read.value(FIELD.classXYear) === 'number'
      ? 'Yes'
      : '';

  const languagesText = view.profile.languages
    .filter((item) => item.ability === READ_WRITE_SPEAK)
    .map((item) => textOf(LANGUAGE_KEYS, item.language))
    .filter((text) => text !== '')
    .join(', ');
  const religionOther = personal.religionOther ?? '';
  const religion =
    personal.religion === 'other' && religionOther !== ''
      ? religionOther
      : textOf(RELIGION_KEYS, personal.religion);

  // P11: the NOC item of a default set is struck only for a clear No.
  const struck =
    NOC_SETS.includes(view.declaration.set) && read.value(FIELD.govtEmployed) === false;
  const declarations = view.declaration.items
    .map((item) => ({
      id: item.id,
      text: declarationText('en', view.declaration, item, view.values),
    }))
    .filter((item) => item.text !== '')
    .map((item, index) => ({
      number: `(${ROMAN[index] ?? String(index + 1)})`,
      text: item.text,
      mark: struck && item.id === NOC_ITEM ? ('struck' as const) : ('plain' as const),
    }));

  const organisation = read.text(FIELD.govtOrganisation);
  const ncoRegistrationNo = read.text(FIELD.ncoRegistrationNo);
  const place = view.place;

  const page1Load = loadOf([
    name,
    fatherName,
    motherName,
    husbandName,
    contact.email,
    post,
    ...addresses.flatMap((item) => [
      item.line,
      item.post_office,
      item.police_station,
      item.district,
      item.pin,
      item.state,
      item.railway_station,
    ]),
  ]);
  const boards = educationRows.map((row) => row.board);
  const page2Load =
    loadOf([...boards, organisation, ncoRegistrationNo, place, name]) +
    declarations.reduce((sum, item) => sum + linesOf(item.text) * DECLARATION_LINE, 0);
  // P8: no text is cut silently; a page 2 that cannot hold its text is refused.
  if (page2Load > PAGE_2_LIMITS.max) throw new LegacyFormError('legacy_layout_overflow', 'page2');
  // A board (a column of 36 % of the width), the organisation and the NCO number (a column of
  // 50 %) wrap sooner: for the choice of the class, they count 2 times.
  const page2Fit = page2Load + loadOf([...boards, organisation, ncoRegistrationNo]);

  return {
    label: { title: labelsOf('en').title ?? '' },
    application_no: applicationNo,
    name,
    father_name: fatherName,
    mother_name: motherName,
    place,
    form_title:
      options.formTitle ?? `APPLICATION FORM FOR THE POST OF ${view.names.en.toUpperCase()}`,
    post,
    checksum,
    gender_text: read.option(FIELD.gender),
    category_text: read.option(FIELD.category),
    ews_text: ewsTextOf(read.value(FIELD.ews)),
    date_of_birth: dateText(dateOfBirth),
    marital_status: maritalTextOf(personal.maritalStatus),
    husband_name: husbandName,
    service_text: read.option(FIELD.serviceGroup),
    service_years: read.twoDigits(FIELD.serviceYears),
    service_months: read.twoDigits(FIELD.serviceMonths),
    service_days: read.twoDigits(FIELD.serviceDays),
    msp_text: read.yesNo(FIELD.msp),
    msp_area: read.option(FIELD.mspArea),
    msp_discipline: read.option(FIELD.mspDiscipline),
    msp_from: dateText(read.value(FIELD.mspFrom)),
    msp_to: dateText(read.value(FIELD.mspTo)),
    mobile: contact.mobile,
    email: contact.email,
    class_x_pass: classXPass,
    exempted_text: read.yesNo(FIELD.nco),
    nco_registration_no: ncoRegistrationNo,
    languages_text: languagesText,
    community: textOf(COMMUNITY_KEYS, personal.community),
    religion,
    employed_text: read.yesNo(FIELD.govtEmployed),
    organisation,
    criminal_text: read.yesNo(FIELD.criminalCase),
    ...feesOf(view),
    submitted_at: legacyDateTimeOf(view.submittedAt),
    fit_page_1: fitOf(page1Load, PAGE_1_LIMITS),
    fit_page_2: fitOf(page2Fit, PAGE_2_LIMITS),
    watermark_tiles: Array.from({ length: WATERMARK_TILES }, () => ({ text: watermark })),
    barcode_page_1: barcodePage1,
    barcode_page_2: barcodePage2,
    addresses,
    education_rows: educationRows,
    legacy_declarations: declarations,
    ...(options.editedAt === undefined
      ? {}
      : { edited: [{ text: legacyDateTimeOf(options.editedAt, 'editedAt') }] }),
  };
}
