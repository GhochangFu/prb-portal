// The document model of the legacy form (R1-76, plan Task 6). The expected values are the values
// of the test-case file; the checksum H2 is a literal made with openssl.
import type { DraftAddress, DraftValues } from '@prb/application';
import { t } from '@prb/ui/text';
import { describe, expect, it } from 'vitest';
import {
  WATERMARK_TILES,
  legacyDateTimeOf,
  legacyDocumentModelOf,
  marksTextOf,
  type LegacyApplicationDocumentModel,
} from '../src/legacy/model.js';
import {
  F1,
  F2,
  F3,
  F4,
  F4B,
  FT1,
  H2,
  K1,
  legacyView,
  type LegacyCandidate,
} from '../src/test-support/legacy-seed.js';
import { decodeCode39 } from './support/code39-decoder.js';
import { expectLegacyError, thrownBy } from './support/legacy-error.js';

/** The model of the view of the candidate on the test drive file, with the key K1. */
function modelOf(
  candidate: LegacyCandidate,
  formTitle: string | undefined = FT1,
): LegacyApplicationDocumentModel {
  return legacyDocumentModelOf(legacyView(candidate), { formTitle, checksumKey: K1 });
}

function decoded(bars: readonly { cls: string }[]): string {
  return decodeCode39(bars.map((bar) => bar.cls)).text;
}

const DECLARATION_KEYS = [
  'declaration.constable2024_v2.a',
  'declaration.constable2024_v2.b',
  'declaration.constable2024_v2.c',
  'declaration.constable2024_v2.d.no',
  'declaration.constable2024_v2.e',
] as const;

const EMPTY_ADDRESS = {
  line: '',
  post_office: '',
  police_station: '',
  district: '',
  pin: '',
  state: '',
  railway_station: '',
};

const F1_PERMANENT_TEXTS = {
  line: '12 Test Para Road',
  post_office: 'Testpur',
  police_station: 'Testpur PS',
  district: 'Test District',
  pin: '700099',
  state: 'West Bengal',
  railway_station: 'Testpur Halt',
};

/** The count of code points of a text. */
function points(text: string): number {
  return Array.from(text).length;
}

/** The page 1 load of a model (plan P8): names, email, post and each part of the 2 addresses. */
function page1Load(model: LegacyApplicationDocumentModel): number {
  const parts = [
    model.name,
    model.father_name,
    model.mother_name,
    model.husband_name,
    model.email,
    model.post,
    ...model.addresses.flatMap((address) => [
      address.line,
      address.post_office,
      address.police_station,
      address.district,
      address.pin,
      address.state,
      address.railway_station,
    ]),
  ];
  return parts.reduce((sum, part) => sum + points(part), 0);
}

describe('legacyDocumentModelOf', () => {
  it('TC-R1-76-21 the values of page 1', () => {
    const model = modelOf(F1);
    expect(model).toMatchObject({
      label: { title: 'Application form' },
      application_no: 'TV26000001',
      form_title: FT1,
      post: 'WBP Constable / Lady Constable 2024',
      name: 'PRIYA SEN',
      gender_text: 'Female',
      category_text: 'SC',
      ews_text: 'Not Applicable',
      date_of_birth: '31/07/1999',
      father_name: 'GOUTAM SEN',
      mother_name: 'RINA SEN',
      marital_status: 'Un-Married',
      husband_name: '',
      service_text: 'Home Guard',
      service_years: '03',
      service_months: '02',
      service_days: '05',
      msp_text: 'Yes',
      msp_area: 'National competition',
      msp_discipline: 'Kabaddi',
      msp_from: '01/02/2021',
      msp_to: '30/11/2023',
      mobile: '9876500002',
      email: 'priya.sen@example.test',
      checksum: H2,
    });
    expect(model.watermark_tiles).toHaveLength(WATERMARK_TILES);
    expect(WATERMARK_TILES).toBe(48);
    for (const tile of model.watermark_tiles) expect(tile).toEqual({ text: 'PC990731HN' });
    expect(decoded(model.barcode_page_1)).toBe('*TV26000001FC990731A*');
  });

  it('TC-R1-76-22 the values of page 2', () => {
    const model = modelOf(F1);
    expect(model).toMatchObject({
      class_x_pass: 'Yes',
      exempted_text: 'Yes',
      nco_registration_no: 'NCO-TEST-0042',
      languages_text: 'Bengali',
      community: 'Rajbansi',
      religion: 'Hinduism',
      employed_text: 'Yes',
      organisation: 'Test Municipality',
      criminal_text: 'No',
      place: 'Testpur',
      submitted_at: '10 Mar 2026 12:00:00',
      name: 'PRIYA SEN',
      checksum: H2,
    });
    expect(model.education_rows).toEqual([
      { examination: 'Madhyamik (Class X)', year: '2015', board: 'WBBSE', marks: '72.00 / A' },
      {
        examination: 'Higher Secondary (10+2)',
        year: '2017',
        board: 'WBCHSE',
        marks: '65.50 / ',
      },
      { examination: 'Graduation', year: '', board: '', marks: '/' },
      { examination: 'Post Graduation', year: '', board: '', marks: '/' },
    ]);
    expect(decoded(model.barcode_page_2)).toBe('*TV26000001FC990731B*');
    expect(model.legacy_declarations).toEqual(
      DECLARATION_KEYS.map((key, index) => ({
        number: ['(i)', '(ii)', '(iii)', '(iv)', '(v)'][index],
        text: t('en', key),
        mark: 'plain',
      })),
    );
  });

  it('TC-R1-76-23 a missing optional value is an empty text', () => {
    const model = modelOf(F2);
    expect(model).toMatchObject({
      husband_name: '',
      msp_text: 'No',
      msp_area: '',
      msp_discipline: '',
      msp_from: '',
      msp_to: '',
      service_text: 'None',
      service_years: '00',
      service_months: '00',
      service_days: '00',
      exempted_text: 'No',
      nco_registration_no: '',
      employed_text: 'No',
      organisation: '',
      email: '',
      community: '',
    });
    expect(model.education_rows.slice(2)).toEqual([
      { examination: 'Graduation', year: '', board: '', marks: '/' },
      { examination: 'Post Graduation', year: '', board: '', marks: '/' },
    ]);
    expect(model.addresses).toEqual([
      { title: 'Complete Mailing Address', ...F1_PERMANENT_TEXTS },
      { title: 'Permanent Address', ...F1_PERMANENT_TEXTS },
    ]);
    const text = JSON.stringify(model);
    expect(text).not.toContain('Not given');
    expect(text).not.toContain('null');
    expect(text).not.toContain('undefined');
  });

  it('TC-R1-76-24 the marks text', () => {
    const pairs: [number | null, string | null, string][] = [
      [72, 'A', '72.00 / A'],
      [72.5, null, '72.50 / '],
      [65.25, '', '65.25 / '],
      [null, 'B+', ' / B+'],
      [null, null, '/'],
      [100, 'O', '100.00 / O'],
      [0, 'F', '0.00 / F'],
      [33.33, 'A+', '33.33 / A+'],
      [99.99, 'AAAAAAAAAA', '99.99 / AAAAAAAAAA'],
    ];
    for (const [marks, grade, text] of pairs) expect(marksTextOf(marks, grade)).toBe(text);
    expect(modelOf(F1).education_rows[0]?.year).toBe('2015');
  });

  it('TC-R1-153-88 an examination without marks and grade has "/" on the form', () => {
    const education = F1.profile.education.map((item) => ({ ...item, marks: null, grade: null }));
    const rows = modelOf({ ...F1, profile: { ...F1.profile, education } }).education_rows;
    expect(rows[0]?.marks).toBe('/');
    expect(rows[0]?.year).toBe('2015');
  });

  it('TC-R1-76-25 the service texts have 2 digits', () => {
    const cases: [DraftValues, [string, string, string]][] = [
      [{ service_group: 'N' }, ['00', '00', '00']],
      [
        { service_group: 'H', service_years: 3, service_months: 2, service_days: 5 },
        ['03', '02', '05'],
      ],
      [
        { service_group: 'E', service_years: 0, service_months: 0, service_days: 0 },
        ['00', '00', '00'],
      ],
      [
        { service_group: 'V', service_years: 40, service_months: 11, service_days: 29 },
        ['40', '11', '29'],
      ],
      [
        { service_group: 'C', service_years: 10, service_months: 0, service_days: 1 },
        ['10', '00', '01'],
      ],
    ];
    for (const [values, texts] of cases) {
      const base = { ...F1.values };
      delete base.service_years;
      delete base.service_months;
      delete base.service_days;
      const model = modelOf({ ...F1, values: { ...base, ...values } });
      expect([model.service_years, model.service_months, model.service_days]).toEqual(texts);
      for (const text of texts) expect(text).toMatch(/^[0-9]{2}$/);
    }
  });

  it('TC-R1-164-03 the watermark has the service group of the horizontal category', () => {
    const codes = ['none', 'exsm', 'agni', 'msp', 'nco', 'hgnvf'];
    const letter = (values: DraftValues) => {
      const base = { ...F1.values };
      delete base.service_group;
      const view = legacyView({ ...F1, values: { ...base, ...values } }, (config) => {
        (config.rules as { form: { fields: unknown[] } }).form.fields.push({
          id: 'horizontal',
          section: 'service',
          type: 'pick_list',
          label: { en: 'Horizontal category', bn: 'অনুভূমিক শ্রেণি' },
          required: false,
          options: codes.map((code) => ({ code, label: { en: code, bn: code } })),
        });
      });
      const model = legacyDocumentModelOf(view, { formTitle: FT1, checksumKey: K1 });
      return model.watermark_tiles[0]?.text.at(-2);
    };
    expect(letter({})).toBe('N');
    expect(letter({ horizontal: 'exsm' })).toBe('E');
    expect(letter({ horizontal: 'hgnvf' })).toBe('H');
    for (const horizontal of ['none', 'agni', 'msp', 'nco']) {
      expect(letter({ horizontal }), horizontal).toBe('N');
    }
    // A drive with the field service_group does not change.
    expect(letter({ service_group: 'V', horizontal: 'exsm' })).toBe('V');
  });

  it('TC-R1-76-26 the dates of the legacy form', () => {
    expect(legacyDateTimeOf(F1.submittedAt)).toBe('10 Mar 2026 12:00:00');
    expect(legacyDateTimeOf('2026-03-10T18:29:59.000Z')).toBe('10 Mar 2026 23:59:59');
    expect(legacyDateTimeOf('2026-03-10T18:30:00.000Z')).toBe('11 Mar 2026 00:00:00');
    expect(legacyDateTimeOf('2026-12-31T18:29:59.999Z')).toBe('31 Dec 2026 23:59:59');
    expectLegacyError(() => legacyDateTimeOf('not a date'), 'date_invalid', 'submittedAt');
    const model = modelOf(F1);
    expect(model.date_of_birth).toBe('31/07/1999');
    expect(model.msp_from).toBe('01/02/2021');
    expect(model.msp_to).toBe('30/11/2023');
    // English only (lead decision L10): the language of the candidate does not change the model.
    expect(modelOf({ ...F1, language: 'bn' })).toEqual(model);
  });

  it('TC-R1-76-29 the 2 address boxes and the railway station', () => {
    expect(modelOf(F1).addresses).toEqual([
      {
        title: 'Complete Mailing Address',
        line: '45 Sample Lane, Flat 3B',
        post_office: 'Samplegunj',
        police_station: 'Sample PS',
        district: 'Sample District',
        pin: '711001',
        state: 'West Bengal',
        railway_station: 'Sample Junction',
      },
      { title: 'Permanent Address', ...F1_PERMANENT_TEXTS },
    ]);

    const address = F1.profile.address;
    if (address === null) throw new Error('F1 has an address');
    const otherState: DraftAddress = {
      ...address.permanent,
      state: { code: 'IN-BR', nameEn: 'Bihar', nameBn: 'বিহার', active: true },
      district: null,
      districtName: 'Test Zila',
      subdivision: null,
      policeStation: null,
      policeStationName: 'Test Thana',
      railwayStation: 'Test Road',
    };
    const other = modelOf({
      ...F1,
      profile: { ...F1.profile, address: { ...address, permanent: otherState } },
    });
    expect(other.addresses[1]).toMatchObject({
      police_station: 'Test Thana',
      district: 'Test Zila',
      state: 'Bihar',
      railway_station: 'Test Road',
    });

    const empty = modelOf({
      ...F1,
      profile: {
        ...F1.profile,
        address: { ...address, permanent: { ...address.permanent, railwayStation: '' } },
      },
    });
    expect(empty.addresses[1]?.railway_station).toBe('');

    // A snapshot with no address: 2 boxes with the title and empty parts.
    const none = modelOf({ ...F1, profile: { ...F1.profile, address: null } });
    expect(none.addresses).toEqual([
      { title: 'Complete Mailing Address', ...EMPTY_ADDRESS },
      { title: 'Permanent Address', ...EMPTY_ADDRESS },
    ]);
  });

  it('TC-R1-76-30 the marital status and the husband name', () => {
    expect(modelOf(F1)).toMatchObject({ marital_status: 'Un-Married', husband_name: '' });
    const f3 = modelOf(F3);
    expect(f3).toMatchObject({ marital_status: 'Married', husband_name: 'AMIT DAS' });
    expect(f3.watermark_tiles[0]?.text).toBe('MC990731HS');

    const old = modelOf({
      ...F1,
      profile: {
        ...F1.profile,
        personal: {
          ...F1.profile.personal,
          maritalStatus: null,
          husbandName: null,
          religion: null,
          community: null,
        },
      },
    });
    expect(old).toMatchObject({
      marital_status: '',
      husband_name: '',
      religion: '',
      community: '',
    });

    // Another code prints as stored; religion other prints its own text.
    const other = modelOf({
      ...F1,
      profile: {
        ...F1.profile,
        personal: {
          ...F1.profile.personal,
          maritalStatus: 'widowed',
          religion: 'other',
          religionOther: 'Test Faith',
          community: 'unknown',
        },
      },
    });
    expect(other).toMatchObject({
      marital_status: 'widowed',
      religion: 'Test Faith',
      community: '',
    });
    const others = modelOf({
      ...F1,
      profile: {
        ...F1.profile,
        personal: { ...F1.profile.personal, religion: 'other', religionOther: '' },
      },
    });
    expect(others.religion).toBe('Others');
  });

  it('TC-R1-76-31 the form title of the model', () => {
    expect(modelOf(F1, FT1).form_title).toBe(FT1);
    expect(
      legacyDocumentModelOf(legacyView(F1), { formTitle: undefined, checksumKey: K1 }).form_title,
    ).toBe('APPLICATION FORM FOR THE POST OF WBP CONSTABLE / LADY CONSTABLE 2024');
  });

  it('TC-R1-76-27 the fee texts', () => {
    const view = legacyView(F1);
    const fees = (model: LegacyApplicationDocumentModel) => [
      model.fee_application,
      model.fee_bank,
      model.fee_processing,
      model.fee_total,
    ];
    const options = { formTitle: FT1, checksumKey: K1 };
    expect(fees(legacyDocumentModelOf(view, options))).toEqual([
      'Rs. 0.00',
      'Rs. 0.00',
      'Rs. 0.00',
      'Rs. 0.00',
    ]);
    expect(
      fees(legacyDocumentModelOf({ ...view, paymentState: 'pending', fee: null }, options)),
    ).toEqual(['', '', '', '']);
    expect(
      fees(
        legacyDocumentModelOf(
          { ...view, paymentState: 'pending', fee: { onlinePaise: 17000 } },
          options,
        ),
      ),
    ).toEqual(['Rs. 170.00', '', '', 'Rs. 170.00']);
  });

  it('TC-R1-76-28 only a clear No strikes the NOC item', () => {
    const marks = (model: LegacyApplicationDocumentModel) =>
      model.legacy_declarations.map((item) => item.mark);
    expect(marks(modelOf(F2))).toEqual(['plain', 'plain', 'plain', 'plain', 'struck']);
    expect(marks(modelOf(F1))).toEqual(['plain', 'plain', 'plain', 'plain', 'plain']);
    const values = { ...F1.values };
    delete values.govt_employed;
    delete values.govt_organisation;
    expect(marks(modelOf({ ...F1, values }))).toEqual([
      'plain',
      'plain',
      'plain',
      'plain',
      'plain',
    ]);
    // A drive set (own texts) is never struck.
    const view = legacyView(F2);
    const drive = legacyDocumentModelOf(
      {
        ...view,
        declaration: {
          source: 'drive',
          set: 'drive',
          items: [{ id: 'e', text: { en: 'Own text', bn: 'Own text' }, choiceField: null }],
        },
      },
      { formTitle: FT1, checksumKey: K1 },
    );
    expect(drive.legacy_declarations).toEqual([{ number: '(i)', text: 'Own text', mark: 'plain' }]);
  });

  it('TC-R1-76-48 the fit classes and the overflow error', () => {
    const f1 = modelOf(F1);
    expect([f1.fit_page_1, f1.fit_page_2]).toEqual(['f0', 'f0']);
    expect(modelOf(F4).fit_page_1).toBe('f2');
    expect(modelOf(F4B).fit_page_1).toBe('f2');

    // The limits of page 1: up to 400 f0, up to 800 f1, else f2.
    const base = page1Load(f1) - points(f1.email);
    const withEmail = (length: number) =>
      modelOf({
        ...F1,
        profile: {
          ...F1.profile,
          contact: { ...F1.profile.contact, email: 'e'.repeat(length) },
        },
      }).fit_page_1;
    expect(withEmail(400 - base)).toBe('f0');
    expect(withEmail(401 - base)).toBe('f1');
    expect(withEmail(800 - base)).toBe('f1');
    expect(withEmail(801 - base)).toBe('f2');

    const view = legacyView(F1);
    const declared = (text: string) =>
      legacyDocumentModelOf(
        {
          ...view,
          declaration: {
            source: 'drive',
            set: 'drive',
            items: [{ id: 'a', text: { en: text, bn: text }, choiceField: null }],
          },
        },
        { formTitle: FT1, checksumKey: K1 },
      );
    const long = 'OVERFLOWTEXT '.repeat(240).slice(0, 3100);
    expectLegacyError(() => declared(long), 'legacy_layout_overflow', 'page2', ['OVERFLOWTEXT']);
    expect(declared('Short own text.').fit_page_2).toBe('f0');
    expect(modelOf(F4).fit_page_2).toBe('f2');

    // The limits of page 2. The load: the code points of the boards, the organisation, the NCO
    // number, the place and the name, and each declaration item rounded up to whole lines of 100
    // code points; up to 3000. For the class, the boards, the organisation and the NCO number
    // count 2 times: up to 1300 f0, up to 1800 f1, else f2.
    const page2 = (place: number, items: readonly string[]) =>
      legacyDocumentModelOf(
        {
          ...legacyView({
            ...F1,
            place: 'p'.repeat(place),
            values: { ...F1.values, govt_organisation: '' },
          }),
          declaration: {
            source: 'drive',
            set: 'drive',
            items: items.map((text, index) => ({
              id: `i${String(index)}`,
              text: { en: text, bn: text },
              choiceField: null,
            })),
          },
        },
        { formTitle: FT1, checksumKey: K1 },
      );
    const lines = (count: number) => Array.from({ length: count }, () => 'd'.repeat(100));
    // F1 with no organisation: the boards WBBSE and WBCHSE (11), the NCO number (13), the name (9).
    const load = 11 + 13 + 9;
    const fit = load + 11 + 13;
    expect(page2(1300 - fit - 1200, lines(12)).fit_page_2).toBe('f0');
    expect(page2(1301 - fit - 1200, lines(12)).fit_page_2).toBe('f1');
    expect(page2(1800 - fit - 1700, lines(17)).fit_page_2).toBe('f1');
    expect(page2(1801 - fit - 1700, lines(17)).fit_page_2).toBe('f2');
    // 1 item of 101 code points is 2 lines.
    expect(page2(1300 - fit - 1200, [...lines(10), 'd'.repeat(101)]).fit_page_2).toBe('f0');
    expect(page2(1300 - fit - 1200, [...lines(11), 'd'.repeat(101)]).fit_page_2).toBe('f1');
    expect(page2(3000 - load - 2900, lines(29)).fit_page_2).toBe('f2');
    expectLegacyError(
      () => page2(3001 - load - 2900, lines(29)),
      'legacy_layout_overflow',
      'page2',
    );
  });

  it('TC-R1-76-36 a value with no legacy code is refused with the field name only', () => {
    const view = legacyView(F1);
    const options = { formTitle: FT1, checksumKey: K1 };
    const absent = ['TV26', '98765'];
    const unknownGender = () =>
      legacyDocumentModelOf({ ...view, values: { ...view.values, gender: 'X' } }, options);
    expectLegacyError(unknownGender, 'legacy_code_missing', 'gender', absent);
    // The 1 letter X is in the file names of the stack of the test runner, so the check of X
    // reads the message and the text of the error; the field gender is the only detail.
    const error = thrownBy(unknownGender);
    expect((error as Error).message).not.toContain('X');
    expect(String(error)).not.toContain('X');
    expectLegacyError(
      () => legacyDocumentModelOf({ ...view, applicationNo: 'TV26_000001' }, options),
      'barcode_text_invalid',
      'applicationNo',
      absent,
    );
    expectLegacyError(
      () =>
        legacyDocumentModelOf(
          {
            ...view,
            profile: { ...view.profile, contact: { ...view.profile.contact, mobile: '98765' } },
          },
          options,
        ),
      'checksum_input_invalid',
      'mobile',
      absent,
    );
  });

  it('a view that is not submitted is refused', () => {
    const view = legacyView(F1);
    const options = { formTitle: FT1, checksumKey: K1 };
    expect(() => legacyDocumentModelOf({ ...view, state: 'draft' }, options)).toThrow(
      'view_not_submitted',
    );
    expect(() => legacyDocumentModelOf({ ...view, place: null }, options)).toThrow(
      'view_not_submitted',
    );
  });

  it('the longest values of F4 and F4b keep each text whole', () => {
    const model = modelOf(F4);
    expect(points(model.name)).toBe(100);
    expect(points(modelOf(F4B).name)).toBe(100);
    expect(model.addresses.map((address) => points(address.line))).toEqual([200, 200]);
    expect(model.education_rows.map((row) => points(row.board))).toEqual([200, 200, 200, 200]);
    expect(model.education_rows.map((row) => row.marks)).toEqual(
      Array.from({ length: 4 }, () => '100.00 / AAAAAAAAAA'),
    );
    expect(points(model.organisation)).toBe(200);
    expect(model.gender_text).toBe('Transgender');
    expect(model.ews_text).toBe('Yes');
    expect(model.languages_text).toBe('Bengali, Nepali');
    expect(model.religion).toBe('Test Faith');
    // The test drive has no category E: an EWS candidate has the drive code G (OQ-8).
    expect(decoded(model.barcode_page_1)).toBe('*ABCDEFG241000000TG000229A*');
  });
});
