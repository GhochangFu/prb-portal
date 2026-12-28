// The lines of the legacy application form that the drive file chooses (R1-88, planner decisions
// P8 and P9): the en label of the block and the text of the stored value. The functions never
// log; they read only the view and the block.
import { communityFieldOf, type DraftView, type FormModel } from '@prb/application';
import { LEGACY_EWS_FIELD, type PdfFacts } from '@prb/drives';

type FormField = FormModel['fields'][number];

/** The text of a field that `showIf` hides, with the rule `not_applicable`. */
export const NOT_APPLICABLE = 'Not Applicable';

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The text of a stored value of a form field (R1-88 P9). '' for no value or a value of a wrong type. */
export function lineValueOf(field: FormField, value: unknown): string {
  switch (field.type) {
    case 'yes_no':
      if (value === true) return 'Yes';
      return value === false ? 'No' : '';
    case 'pick_list': {
      if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') {
        return '';
      }
      if (value === '') return '';
      const found = field.options.find((item) => item.code === value);
      return found === undefined ? String(value) : found.label.en;
    }
    case 'number':
      return typeof value === 'number' && Number.isFinite(value)
        ? value.toFixed(field.decimals)
        : '';
    case 'date': {
      if (typeof value !== 'string') return '';
      // The parts of the text: a calendar date has no time zone (no Date object).
      const match = DATE.exec(value);
      if (match === null) return value;
      const [, year = '', month = '', day = ''] = match;
      return `${day}/${month}/${year}`;
    }
    case 'text':
      return typeof value === 'string' ? value : '';
  }
}

/**
 * The pairs of the lines of the block, in the order of the block. A field that `showIf` hides:
 * NOT_APPLICABLE (its stored value is not read), or no pair with the rule `omit`. R1-94: the line
 * of the field `ews` gives no pair for each candidate (the category line carries EWS). R1-142: the
 * community of the drive gives no pair (it prints beside the category).
 */
export function pdfLinesOf(view: DraftView, pdf: PdfFacts): { label: string; value: string }[] {
  const visible = new Set(view.visibleFields);
  const community = communityFieldOf(view.form.fields);
  const pairs: { label: string; value: string }[] = [];
  for (const line of pdf.lines) {
    if (line.field === LEGACY_EWS_FIELD || line.field === community) continue;
    if (!visible.has(line.field)) {
      if (line.hidden === 'not_applicable') {
        pairs.push({ label: line.label.en, value: NOT_APPLICABLE });
      }
      continue;
    }
    const field = view.form.fields.find((item) => item.id === line.field);
    const value = Object.hasOwn(view.values, line.field) ? view.values[line.field] : undefined;
    pairs.push({
      label: line.label.en,
      value: field === undefined ? '' : lineValueOf(field, value),
    });
  }
  return pairs;
}
