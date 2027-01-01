// R1-153: the drive check of the legacy application PDF with the table "Documents submitted". It
// builds the largest applications that the form permits (each text at its limit, each document that
// 1 application can need) and refuses the drive when 1 of them does not fit 2 pages. So a submit or
// an edit never fails because of the size of the PDF.
import type { RuleConfig } from '@prb/rules';
import { applicationPartsOf } from './document-sets.js';
import type { ErrorList } from './errors.js';
import {
  DEFAULT_DECLARATION_POINTS,
  LEGACY_EWS_FIELD,
  LEGACY_WORST,
  defaultDeclarationSetOf,
  legacyItemNumber,
} from './legacy-layout.js';
import {
  WIDEST_LETTER,
  legacyPagesFitOf,
  textWidthOf,
  type LegacyPagesText,
  type PageFit,
} from './legacy-pages.js';
import type { DriveFacts, PdfLineFacts } from './types.js';

type FormField = RuleConfig['form']['fields'][number];

/**
 * The longest texts of a candidate, in code points. Guard tests compare them with the limits of the
 * profile, the account and the application.
 */
export const LEGACY_PAGES_WORST = Object.freeze({
  ...LEGACY_WORST,
  husbandName: 45,
  email: 254,
  line: 200,
  postOffice: 100,
  policeStation: 100,
  district: 100,
  state: 40,
  railwayStation: 100,
  grade: 10,
  religion: 30,
  place: 50,
  /** The longest name of an OBC community, with its brackets. */
  obcCommunity: 74,
} as const);

/** A letter of the texts of the default declarations: a little wider than the mean letter. */
const DECLARATION_LETTER = 'd';

/** The field of the post (STANDARD_FIELDS.post): the PDF prints its option in place of the name. */
const LEGACY_POST_FIELD = 'post_option';

/** The widest text of the list. */
function widest(texts: readonly string[]): string {
  return texts.reduce((best, text) => (textWidthOf(text) > textWidthOf(best) ? text : best), '');
}

/** False when each fee row of the drive is 0: then the PDF has no fee lines (R1-166). */
function hasFee(rules: RuleConfig): boolean {
  return rules.fee.rows.some(
    ({ applicationFee, processingCharge, channels }) =>
      applicationFee + processingCharge > 0 || Object.values(channels).some((charge) => charge > 0),
  );
}

/**
 * The largest texts of the 2 pages, with each candidate text made of the pattern. `needed`: the
 * documents of the table.
 */
export function legacyPagesWorstText(
  rules: RuleConfig,
  facts: Pick<DriveFacts, 'names' | 'formTitle' | 'declaration'> & {
    pdf: NonNullable<DriveFacts['pdf']>;
  },
  pattern: string,
  needed: RuleConfig['documents'] = rules.documents,
): LegacyPagesText {
  const of = (count: number) => pattern.repeat(count).slice(0, count);
  const fields = new Map(rules.form.fields.map((field) => [field.id, field]));
  const optionsOf = (field: FormField | undefined) =>
    field?.type === 'pick_list' ? field.options.map((option) => option.label.en) : [];
  const valueOf = (field: FormField): string => {
    switch (field.type) {
      case 'yes_no':
        return 'Yes';
      case 'pick_list':
        return widest(optionsOf(field));
      case 'number':
        return widest([field.min.toFixed(field.decimals), field.max.toFixed(field.decimals)]);
      case 'date':
        return '30/06/2026';
      case 'text':
        return of(field.maxLength);
    }
  };
  const community = rules.form.fields.find(
    (field) => field.type === 'pick_list' && field.limitBy === 'category',
  );
  const lines = facts.pdf.lines.flatMap((line) => {
    const field = fields.get(line.field);
    if (field === undefined || field.id === LEGACY_EWS_FIELD || field === community) return [];
    const texts = [valueOf(field), line.hidden === 'not_applicable' ? 'Not Applicable' : ''];
    return [{ label: line.label.en, value: widest(texts) }];
  });
  const declarations =
    facts.declaration === null
      ? DEFAULT_DECLARATION_POINTS[defaultDeclarationSetOf(rules)].map((count) =>
          DECLARATION_LETTER.repeat(count),
        )
      : facts.declaration.items.map((item) => item.en).filter((text) => text !== '');
  const address = {
    line: of(LEGACY_PAGES_WORST.line),
    post_office: of(LEGACY_PAGES_WORST.postOffice),
    police_station: of(LEGACY_PAGES_WORST.policeStation),
    district: of(LEGACY_PAGES_WORST.district),
    pin: '700000',
    state: of(LEGACY_PAGES_WORST.state),
    railway_station: of(LEGACY_PAGES_WORST.railwayStation),
  };
  const documents = needed.map((document, index) => {
    const details = (document.details ?? []).flatMap((id) => fields.get(id) ?? []);
    const [number, authority] = details.filter((field) => field.type !== 'date');
    return {
      number: String(index + 1),
      name: document.label.en,
      document_no: number === undefined ? '-' : valueOf(number),
      issue_date: '30/06/2026',
      authority: authority === undefined ? '-' : valueOf(authority),
    };
  });
  const post = widest([facts.names.en, ...optionsOf(fields.get(LEGACY_POST_FIELD))]);
  return {
    form_title:
      facts.formTitle?.en ?? `APPLICATION FORM FOR THE POST OF ${facts.names.en.toUpperCase()}`,
    post,
    name: of(LEGACY_PAGES_WORST.name),
    category_text: `${widest(optionsOf(fields.get('category')))} ${of(LEGACY_PAGES_WORST.obcCommunity)}`,
    community: widest(optionsOf(community)),
    father_name: of(LEGACY_PAGES_WORST.name),
    mother_name: of(LEGACY_PAGES_WORST.name),
    marital_status: 'Un-Married',
    husband_name: of(LEGACY_PAGES_WORST.husbandName),
    mobile: '9800000000',
    email: of(LEGACY_PAGES_WORST.email),
    addresses: [address, address],
    education: facts.pdf.examinations.map(() => ({
      examination: 'Higher Secondary (10+2)',
      year: '2000',
      board: of(LEGACY_PAGES_WORST.board),
      marks: `100.00 / ${of(LEGACY_PAGES_WORST.grade)}`,
    })),
    lines,
    languages: 'Bengali, Nepali',
    religion: of(LEGACY_PAGES_WORST.religion),
    fee: hasFee(rules),
    declarations: declarations.map((text, index) => ({ number: legacyItemNumber(index), text })),
    place: of(LEGACY_PAGES_WORST.place),
    documents,
  };
}

/** An ordinary text in capital letters (the names and the addresses are often in capitals). */
export const CAPITAL_TEXT = 'BURDWAN SADAR SUBDIVISION ';

/** True when a document of the drive has details: then the PDF has the table of the documents. */
export function printsDocuments(rules: Pick<RuleConfig, 'documents'>): boolean {
  return rules.documents.some((document) => (document.details ?? []).length > 0);
}

/**
 * The lines in the order that needs the largest height: each long line beside a short line. A real
 * application can leave out a line, and then the other lines move 1 place.
 */
function highestOrder(text: LegacyPagesText): LegacyPagesText {
  const widthOf = ({ label, value }: LegacyPagesText['lines'][number]) =>
    textWidthOf(`${label} : ${value}`);
  const sorted = [...text.lines].sort((a, b) => widthOf(b) - widthOf(a));
  const long = sorted.slice(0, Math.ceil(sorted.length / 2));
  const short = sorted.slice(long.length).reverse();
  return {
    ...text,
    lines: long.flatMap((line, index) => [line, ...short.slice(index, index + 1)]),
  };
}

/**
 * The drive check of a legacy form with the table: `legacy_layout_overflow` at `pdf` when a largest
 * application does not fit 2 pages: with ordinary capital letters in 7 points or more, and with the
 * widest letter of the fonts in the last class. So a real candidate has a form that is easy to read,
 * and no application that the form permits fails. R1-156, R1-166: the PDF prints only the documents
 * and the lines that the answers need, so parts that exclude each other are not counted together.
 */
export function checkLegacyPages(rules: RuleConfig, facts: DriveFacts, errors: ErrorList): void {
  const { pdf } = facts;
  if (pdf === undefined) return;
  const readable = (fit: PageFit) => fit === 'f0' || fit === 'f1' || fit === 'f2';
  const fits = (documents: RuleConfig['documents'], lines: readonly PdfLineFacts[]): boolean => {
    const part = { ...facts, pdf: { ...pdf, lines: [...lines] } };
    const fitOf = (pattern: string) =>
      legacyPagesFitOf(highestOrder(legacyPagesWorstText(rules, part, pattern, documents)));
    const capitals = fitOf(CAPITAL_TEXT);
    return (
      capitals !== null &&
      readable(capitals.page1) &&
      readable(capitals.page2) &&
      fitOf(WIDEST_LETTER) !== null
    );
  };
  const parts = applicationPartsOf(rules, pdf.lines);
  if (!parts.every(({ documents, lines }) => fits(documents, lines))) {
    errors.add('pdf', 'legacy_layout_overflow');
  }
}

/**
 * The checks of a drive whose PDF has the table. A document has at the most 1 date and 2 other
 * details (the columns of the table), and the legacy form needs the block `pdf`: its 15 fixed rows
 * of 2024 leave no space for the table.
 */
export function checkDocumentTable(
  rules: RuleConfig,
  facts: Pick<DriveFacts, 'pdf' | 'templates'>,
  errors: ErrorList,
): void {
  if (!printsDocuments(rules)) return;
  const types = new Map(rules.form.fields.map((field) => [field.id, field.type]));
  rules.documents.forEach((document, index) => {
    const details = document.details ?? [];
    const dates = details.filter((id) => types.get(id) === 'date').length;
    if (dates > 1 || details.length - dates > 2) {
      errors.add(`rules.documents[${String(index)}].details`, 'invalid_value');
    }
  });
  if (facts.templates?.applicationPdf === 'application_pdf_legacy' && facts.pdf === undefined) {
    errors.add('pdf', 'missing');
  }
}
