/** Fixed limits of the rule engine. */
export const LIMITS = {
  conditionDepth: 16,
  conditionNodes: 20_000,
  fields: 500,
  options: 1_000,
  labelLength: 200,
  helpLength: 2_000,
  maxLength: 2_000,
  amount: 100_000_000,
  candidateKeys: 1_000,
  echoLength: 64,
  copyDepth: 64,
  maxCopyErrors: 1_000,
} as const;

/** The field types of a form. */
export const FIELD_TYPES: readonly string[] = ['text', 'number', 'pick_list', 'date', 'yes_no'];

/** The text formats that a text field can have. */
export const FORMAT_NAMES: readonly string[] = [
  'name_en',
  'name_bn',
  'mobile_in',
  'pin_in',
  'email',
];

/** The operators of a condition. */
export const CONDITION_OPS: readonly string[] = [
  'eq',
  'ne',
  'in',
  'not_in',
  'gt',
  'gte',
  'lt',
  'lte',
  'is_true',
  'is_set',
  'all',
  'any',
  'not',
];

/** Names that an id or a channel key cannot have, because they exist on each object. */
export const RESERVED_NAMES: readonly string[] = [
  'constructor',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
  'toString',
  'valueOf',
];

/** The compare operators of a cross-field rule. */
export const COMPARE_OPS: readonly string[] = ['gt', 'gte', 'lt', 'lte', 'eq', 'ne'];

/** The most sections of a form. */
export const MAX_SECTIONS = 50;

/** The most entries of a list such as bands, fee rows, documents, rules or cross-field rules. */
export const MAX_LIST = 200;

/** The keys of a service length. */
export const SERVICE_KEYS: readonly string[] = ['years', 'months', 'days'];

/** The limits of the files that a candidate uploads (R1-15). The sizes are in KB. */
export const UPLOAD_LIMITS = {
  minKb: 1,
  maxKb: 2048,
  minPx: 32,
  maxPx: 2000,
  imageTypes: ['image/jpeg'],
  documentTypes: ['application/pdf', 'image/jpeg'],
} as const;
