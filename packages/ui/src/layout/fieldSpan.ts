// The span of a field in the field grid of layout A (R1-58, revamp §6.4). The field type sets the
// span; the drive configuration does not (§6.2 item 4), so a `span` key of the field is not read.

export type FieldSpan = 1 | 2 | 3;

export interface SpanField {
  /** 'text' | 'number' | 'date' | 'pick_list' | 'yes_no' | 'address' | 'table' | 'upload'. */
  type: string;
  maxLength?: number | undefined;
  options?: readonly unknown[] | undefined;
  /** How a pick_list shows. Default 'select'. */
  control?: 'select' | 'radios' | undefined;
  /** The number of characters of the label (R1-141). */
  labelLength?: number | undefined;
  /** The number of characters of the help text above the control (R1-141). */
  helpLength?: number | undefined;
  /** true: an answer of this field shows or hides more fields (R1-141). */
  leads?: boolean | undefined;
}

/** The longest text (in characters) that fits in 1 column. */
const SHORT_TEXT = 60;
/** The most radios that fit in 1 column. A longer list gets the full row (R1-121). */
const SHORT_RADIOS = 4;
/** The longest label (in characters) that stays on 1 line in 1 column and in 2 columns (R1-141). */
const SHORT_LABEL = 40;
const LONG_LABEL = 95;
/** The same for the help text above the control: its letters are smaller. */
const SHORT_HELP = 65;
const LONG_HELP = 130;

/**
 * text: maxLength 1 to 60 gives 1; more than 60 or no maxLength gives 2.
 * number, date, yes_no: 1. pick_list: 3 when control is 'radios' and it has more than 4 options, else 1.
 * address, table, upload: 3. A type that is not known: 3 (a full row is the safe layout).
 * R1-141: radios that show more fields take the full row, so that those fields start a new row. A
 * label of more than 40 characters gives 2 or more, of more than 95 gives 3: a label on 2 lines
 * moves its box below the boxes of the same row. A help text has the limits 65 and 130. A date with
 * such a label takes the full row, because the labels of its 3 boxes are above them.
 */
export function fieldSpan(field: SpanField): FieldSpan {
  const label = textSpan(field.labelLength, SHORT_LABEL, LONG_LABEL);
  const help = textSpan(field.helpLength, SHORT_HELP, LONG_HELP);
  if (field.type === 'date' && label > 1) return 3;
  return Math.max(typeSpan(field), label, help) as FieldSpan;
}

function textSpan(length: number | undefined, short: number, long: number): FieldSpan {
  if (length === undefined || length <= short) return 1;
  return length <= long ? 2 : 3;
}

function typeSpan(field: SpanField): FieldSpan {
  switch (field.type) {
    case 'text':
      return field.maxLength !== undefined && field.maxLength <= SHORT_TEXT ? 1 : 2;
    case 'number':
    case 'date':
    case 'yes_no':
      return 1;
    case 'pick_list':
      return field.control === 'radios' &&
        (field.leads === true || (field.options?.length ?? 0) > SHORT_RADIOS)
        ? 3
        : 1;
    default:
      return 3;
  }
}
