// The pure functions of the helpdesk search pages (R1-25, design §11.2 item 4): the checks of the
// search form, the texts of the values, and the generic walk over the profile view. The admin group
// checks each value again: these functions only decide what the page shows and when it calls the
// admin group. No 'server-only': the search form uses them in the browser. No server module, no
// setting, no database, and no log line (a search text is a candidate value).
import { formatIst, MONTHS } from './audit-view';
import { HELPDESK_TEXT, wordOf } from './messages';

/** The candidate ID of a path (planner decision P5): the nil UUID has no valid variant. */
export const CANDIDATE_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * The slots of a file link: `photo`, `signature` or `document.<id>`. A copy of the rule of parseSlot
 * of @prb/application (its DOCUMENT_ID), because the console does not import that package (a
 * browser bundle); a test reads the rule from the source and compares.
 */
export const SLOT = /^(?:photo|signature|document\.(?:[A-Za-z][A-Za-z0-9_]{0,63}))$/;
const DOCUMENT_PREFIX = 'document.';

/**
 * The slot part of a file path that the file route sends to the admin group (lead ruling: the
 * slot rule of parseSlot). SLOT, and each other text of the characters of a slot that starts with
 * a letter (for example `Photo`, `video`, `document.Caste`): the admin group answers 404
 * slot_not_found or file_not_found. Each other text makes no call (400). The characters are
 * SLOT_CHARACTERS of apps/api/src/helpdesk/files-read.ts (a test compares them); the first letter
 * keeps out the path segments `.` and `..` (a URL would remove them: another route of the admin
 * group). Each slot of SLOT starts with a letter.
 */
export const SLOT_PATH = /^[A-Za-z][A-Za-z0-9_.]*$/;

/**
 * The drive code of a file link. A copy of DRIVE_CODE of admin-api.server.ts: the components load
 * no .server module (TC-R1-29-74).
 */
export const FILE_DRIVE_CODE = /^[a-z][a-z0-9_]{0,52}$/;

export const SEARCH_KINDS = [
  'application_no',
  'registration_no',
  'mobile',
  'email',
  'name_dob',
] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

export interface SearchForm {
  kind: string;
  value: string;
  dateOfBirth: string;
}

type FieldProblem = { field: string; message: string };

// The rules below are copies of the rules of the admin group (apps/api/src/helpdesk/search-input.ts):
// the console cannot import them (an API module with server code). The admin group checks again.
const ASCII_ONLY = /^\p{ASCII}*$/u;
const APPLICATION_NO = /^[A-Z]{2}[0-9]{8,10}$/;
const REGISTRATION_NO = /^WBPRB[0-9]{2}R[0-9]{7}$/;
const MOBILE = /^[6-9][0-9]{9}$/;
const CONTROL = /\p{Cc}/u;
const EMAIL_BAD = /[\s\p{Cc}]/u;
const LETTER = /\p{L}/u;
const DATE = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;
const EMAIL_MIN = 3;
const EMAIL_MAX = 254;
const NAME_MAX = 100;
const NAME_MIN_LETTERS = 2;

function codePoints(text: string): string[] {
  return Array.from(text);
}

function asciiCode(text: string, pattern: RegExp): string | null {
  if (!ASCII_ONLY.test(text)) return null;
  const code = text.trim().toUpperCase();
  return pattern.test(code) ? code : null;
}

function normalMobile(text: string): string | null {
  let digits = text.replace(/[ -]/g, '');
  if (digits.startsWith('+91')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return MOBILE.test(digits) ? digits : null;
}

function normalEmail(text: string): string | null {
  const email = text.trim().toLowerCase();
  const length = codePoints(email).length;
  if (length < EMAIL_MIN || length > EMAIL_MAX || EMAIL_BAD.test(email)) return null;
  const parts = email.split('@');
  return parts.length === 2 && parts[0] !== '' && parts[1] !== '' ? email : null;
}

function isRealDate(text: string): boolean {
  const match = DATE.exec(text);
  if (match === null) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    year >= 1 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

// The normal form of the value of a kind other than name_dob, or the error text.
function otherKind(
  kind: Exclude<SearchKind, 'name_dob'>,
  value: string,
): { value: string } | { message: string } {
  const rules = {
    application_no: [(v: string) => asciiCode(v, APPLICATION_NO), HELPDESK_TEXT.applicationNo],
    registration_no: [(v: string) => asciiCode(v, REGISTRATION_NO), HELPDESK_TEXT.registrationNo],
    mobile: [normalMobile, HELPDESK_TEXT.mobile],
    email: [normalEmail, HELPDESK_TEXT.email],
  } as const;
  const [normalize, message] = rules[kind];
  const normal = normalize(value);
  return normal === null ? { message } : { value: normal };
}

/**
 * The body for the admin group ({ kind, value } and, only for name_dob, dateOfBirth), or the errors
 * in the order of the fields. field: the id of the form field. An empty text gives "Enter a search
 * text."; a form with an error sends no request.
 */
export function validateSearch(
  form: SearchForm,
): { ok: true; body: Record<string, string> } | { ok: false; errors: FieldProblem[] } {
  const { kind } = form;
  if (!(SEARCH_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, errors: [{ field: 'helpdesk-kind', message: HELPDESK_TEXT.chooseKind }] };
  }
  const errors: FieldProblem[] = [];
  const fail = (field: string, message: string) => errors.push({ field, message });
  if (form.value.trim() === '') {
    fail('helpdesk-value', HELPDESK_TEXT.enterText);
    if (kind === 'name_dob') validateDob(form.dateOfBirth, fail);
    return { ok: false, errors };
  }
  if (kind !== 'name_dob') {
    const checked = otherKind(kind as Exclude<SearchKind, 'name_dob'>, form.value);
    // The date of birth of another kind is not sent.
    return 'message' in checked
      ? { ok: false, errors: [{ field: 'helpdesk-value', message: checked.message }] }
      : { ok: true, body: { kind, value: checked.value } };
  }
  const name = form.value.normalize('NFC').trim();
  const length = codePoints(name).length;
  if (CONTROL.test(name)) fail('helpdesk-value', HELPDESK_TEXT.nameInvalid);
  else if (length > NAME_MAX) fail('helpdesk-value', HELPDESK_TEXT.nameLong);
  else if (codePoints(name).filter((char) => LETTER.test(char)).length < NAME_MIN_LETTERS) {
    fail('helpdesk-value', HELPDESK_TEXT.nameShort);
  }
  validateDob(form.dateOfBirth, fail);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, body: { kind, value: name, dateOfBirth: form.dateOfBirth } };
}

function validateDob(dateOfBirth: string, fail: (field: string, message: string) => void): void {
  if (dateOfBirth === '') fail('helpdesk-dob', HELPDESK_TEXT.dobRequired);
  else if (!isRealDate(dateOfBirth)) fail('helpdesk-dob', HELPDESK_TEXT.dobInvalid);
}

/** '98XXXXX210' -> '+91 98XXX XX210'. A text of another form shows as it is. */
export function formatMaskedMobile(masked: string): string {
  return /^[6-9][0-9X]{9}$/.test(masked) ? `+91 ${masked.slice(0, 5)} ${masked.slice(5)}` : masked;
}

/** '9876543210' -> '+91 98765 43210'. A text of another form shows as it is. */
export function formatMobile(mobile: string): string {
  return MOBILE.test(mobile) ? `+91 ${mobile.slice(0, 5)} ${mobile.slice(5)}` : mobile;
}

/** The Aadhaar value of the profile view: only the last 4 digits ever show. */
export function aadhaarText(aadhaar: unknown): string {
  if (typeof aadhaar === 'object' && aadhaar !== null) {
    const value = aadhaar as Record<string, unknown>;
    if (typeof value['last4'] === 'string' && /^[0-9]{4}$/.test(value['last4'])) {
      return `XXXX XXXX ${value['last4']}`;
    }
    if (value['unreadable'] === true) return HELPDESK_TEXT.aadhaarUnreadable;
  }
  return HELPDESK_TEXT.notGiven;
}

/** '2003-08-14' -> '14 Aug 2003'. A text of another form shows as it is. */
export function formatDate(date: string): string {
  const match = DATE.exec(date);
  const month = match === null ? undefined : MONTHS[Number(match[2]) - 1];
  if (match === null || month === undefined) return date;
  return `${String(Number(match[3]))} ${month} ${match[1] ?? ''}`;
}

/**
 * An ISO time in IST to the minute: '15 Dec 2026, 23:59 IST' (formatIst of audit-view without the
 * seconds; the helpdesk pages show no seconds). null: 'Not given'.
 */
export function formatTime(iso: string | null): string {
  if (iso === null) return HELPDESK_TEXT.notGiven;
  return formatIst(iso).replace(/(\d{2}:\d{2}):\d{2} IST$/, '$1 IST');
}

export function applicationStateWord(state: string | null): string {
  return state === null
    ? HELPDESK_TEXT.notGiven
    : wordOf(HELPDESK_TEXT.applicationStates, state, state);
}

export function paymentStateWord(state: string | null): string {
  return state === null
    ? HELPDESK_TEXT.notGiven
    : wordOf(HELPDESK_TEXT.paymentStates, state, state);
}

/** The text of the link of a file: the photo and the signature by name, a document by its label. */
export function fileLinkText(file: { slot: string; label: { en: string } | null }): string {
  if (file.slot === 'photo') return HELPDESK_TEXT.openPhoto;
  if (file.slot === 'signature') return HELPDESK_TEXT.openSignature;
  const id = file.slot.startsWith(DOCUMENT_PREFIX)
    ? file.slot.slice(DOCUMENT_PREFIX.length)
    : file.slot;
  return HELPDESK_TEXT.download(file.label?.en ?? id);
}

/** '1 candidate found' | 'n candidates found'. */
export function countCaption(n: number): string {
  return HELPDESK_TEXT.count(String(n), n === 1);
}

export interface ProfileRowView {
  key: string;
  label: string;
  value: string;
}

export interface ProfileGroupView {
  key: string;
  title: string;
  rows: ProfileRowView[];
  groups: ProfileGroupView[];
}

// The deepest level of the walk; a deeper value shows as its JSON text (the view has 4 levels).
const MAX_DEPTH = 8;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function labelOf(key: string): string {
  return wordOf(HELPDESK_TEXT.profileLabels, key, key);
}

// The text of a value that is not a group. It is React text: never used as HTML.
function scalarText(path: string, key: string, value: unknown): string {
  if (path === 'aadhaar') return aadhaarText(value);
  if (value === null || value === undefined) return HELPDESK_TEXT.notGiven;
  if (typeof value === 'boolean') return value ? HELPDESK_TEXT.yes : HELPDESK_TEXT.no;
  if (typeof value === 'string') {
    if (key === 'dateOfBirth') return formatDate(value);
    if (key === 'mobile') return formatMobile(value);
    return value;
  }
  if (typeof value === 'number' || typeof value === 'bigint') return String(value);
  return JSON.stringify(value);
}

// An array of objects is a group with 1 group for each item; any other array is 1 row.
function isItemList(value: unknown): value is unknown[] {
  return Array.isArray(value) && value.length > 0 && value.some((item) => isObject(item));
}

function walk(
  object: Record<string, unknown>,
  path: string,
  depth: number,
): { rows: ProfileRowView[]; groups: ProfileGroupView[] } {
  const rows: ProfileRowView[] = [];
  const groups: ProfileGroupView[] = [];
  for (const [key, value] of Object.entries(object)) {
    const at = path === '' ? key : `${path}.${key}`;
    if (at !== 'aadhaar' && depth < MAX_DEPTH && isObject(value)) {
      groups.push({ key: at, title: labelOf(key), ...walk(value, at, depth + 1) });
    } else if (depth < MAX_DEPTH && isItemList(value)) {
      const items = value.map((item, index): ProfileGroupView => {
        const itemKey = `${at}.${String(index)}`;
        const title = `${labelOf(key)} ${String(index + 1)}`;
        return isObject(item)
          ? { key: itemKey, title, ...walk(item, itemKey, depth + 1) }
          : {
              key: itemKey,
              title,
              rows: [{ key: itemKey, label: title, value: scalarText(itemKey, key, item) }],
              groups: [],
            };
      });
      groups.push({ key: at, title: labelOf(key), rows: [], groups: items });
    } else if (Array.isArray(value)) {
      const text =
        value.length === 0
          ? HELPDESK_TEXT.notGiven
          : value.map((item) => scalarText(`${at}[]`, key, item)).join(', ');
      rows.push({ key: at, label: labelOf(key), value: text });
    } else {
      rows.push({ key: at, label: labelOf(key), value: scalarText(at, key, value) });
    }
  }
  return { rows, groups };
}

/**
 * The profile view as groups (planner decision P12): a generic walk, so a new key of the view
 * shows with no change here. Each key gives 1 row or 1 group; none is dropped. An object is a
 * group, a list of objects is a group of items, any other list is 1 row. A known key has the label
 * of HELPDESK_TEXT.profileLabels; any other key shows its own text. The keys of the top level that
 * are not groups are in the first group `overview`. Not an object: no group.
 */
export function profileGroups(view: unknown): ProfileGroupView[] {
  if (!isObject(view)) return [];
  const { rows, groups } = walk(view, '', 0);
  return rows.length === 0
    ? groups
    : [{ key: 'overview', title: HELPDESK_TEXT.overview, rows, groups: [] }, ...groups];
}

/**
 * The name of the candidate of the profile view (personal.name), for the heading of the detail.
 * A view with no name text gives null (the page then shows the registration number).
 */
export function candidateName(profile: unknown): string | null {
  if (!isObject(profile)) return null;
  const personal = profile['personal'];
  if (!isObject(personal)) return null;
  const name = personal['name'];
  return typeof name === 'string' && name.trim() !== '' ? name : null;
}
