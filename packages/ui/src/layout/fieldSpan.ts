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
}

/** The longest text (in characters) that fits in 1 column. */
const SHORT_TEXT = 60;
/** The most radios that fit in 1 column. A longer list gets the full row (R1-121). */
const SHORT_RADIOS = 4;

/**
 * text: maxLength 1 to 60 gives 1; more than 60 or no maxLength gives 2.
 * number, date, yes_no: 1. pick_list: 3 when control is 'radios' and it has more than 4 options, else 1.
 * address, table, upload: 3. A type that is not known: 3 (a full row is the safe layout).
 */
export function fieldSpan(field: SpanField): FieldSpan {
  switch (field.type) {
    case 'text':
      return field.maxLength !== undefined && field.maxLength <= SHORT_TEXT ? 1 : 2;
    case 'number':
    case 'date':
    case 'yes_no':
      return 1;
    case 'pick_list':
      return field.control === 'radios' && (field.options?.length ?? 0) > SHORT_RADIOS ? 3 : 1;
    default:
      return 3;
  }
}
