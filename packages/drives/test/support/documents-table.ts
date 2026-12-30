// R1-153: the test drive with the table "Documents submitted" in the application PDF. A copy is in
// packages/documents/src/test-support/documents-seed.ts (a package cannot import a test file).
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
