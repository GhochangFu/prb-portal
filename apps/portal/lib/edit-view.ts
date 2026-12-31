// R1-22 (plan Task 6 contract): the answer of GET and POST .../application/edit (EditView). The
// page reads it with parseEditView: an answer of another shape is not cast.
import { parseDraftView, type DraftView } from '@prb/application/form';
import type { EditWindowState } from '@prb/drives';

export interface CategoryChange {
  from: string;
  to: string[];
}

/** A checked file of a document that the submitted application does not need (R1-85): no save uses
 *  it yet. */
export interface EditUpload {
  slot: string;
  sizeBytes: number;
  contentType: string;
  checkedAt: string;
}

export interface RuleText {
  ruleId: string;
  text: { en: string; bn: string };
}

export interface EditView {
  applicationNo: string;
  /** The version of the application: edit count + 1. The save sends it back. */
  version: number;
  window: EditWindowState;
  held: boolean;
  /** The PRB admin cancelled the application: the page has no inputs. */
  cancelled: boolean;
  editsUsed: number;
  /** 0 when window is 'none'. */
  editsLeft: number;
  opensAt?: string | undefined;
  closesAt?: string | undefined;
  maxEdits?: number | undefined;
  /** The fields that an edit can change; not for 'none'. */
  fields?: string[] | undefined;
  categoryChanges?: CategoryChange[] | undefined;
  uploads: EditUpload[];
  /** The texts of the rules that do not apply to the current values (R1-153). */
  ruleTexts?: RuleText[] | undefined;
  /** The submitted view: the current values. */
  view: DraftView;
}

const WINDOWS: readonly EditWindowState[] = ['none', 'not_open', 'open', 'closed'];

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isTexts(value: unknown): value is string[] {
  return Array.isArray(value) && (value as unknown[]).every((item) => typeof item === 'string');
}

function optional<T>(
  body: Record<string, unknown>,
  key: string,
  check: (value: unknown) => value is T,
): { ok: boolean; value: T | undefined } {
  const value = body[key];
  if (value === undefined) return { ok: true, value: undefined };
  return check(value) ? { ok: true, value } : { ok: false, value: undefined };
}

function isText(value: unknown): value is string {
  return typeof value === 'string';
}

function isChanges(value: unknown): value is CategoryChange[] {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      (item) => isObject(item) && typeof item.from === 'string' && isTexts(item.to),
    )
  );
}

function isRuleTexts(value: unknown): value is RuleText[] {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      (item) =>
        isObject(item) &&
        typeof item.ruleId === 'string' &&
        isObject(item.text) &&
        typeof item.text.en === 'string' &&
        typeof item.text.bn === 'string',
    )
  );
}

function isUploads(value: unknown): value is EditUpload[] {
  return (
    Array.isArray(value) &&
    (value as unknown[]).every(
      (item) =>
        isObject(item) &&
        typeof item.slot === 'string' &&
        isCount(item.sizeBytes) &&
        typeof item.contentType === 'string' &&
        typeof item.checkedAt === 'string',
    )
  );
}

/** The EditView of an answer, or null when the answer has another shape. */
export function parseEditView(body: unknown): EditView | null {
  if (!isObject(body)) return null;
  const { applicationNo, version, window, held, cancelled, editsUsed, editsLeft } = body;
  if (typeof applicationNo !== 'string' || !isCount(version) || version < 1) return null;
  if (!WINDOWS.includes(window as EditWindowState) || typeof held !== 'boolean') return null;
  if (typeof cancelled !== 'boolean') return null;
  if (!isCount(editsUsed) || !isCount(editsLeft)) return null;
  const opensAt = optional(body, 'opensAt', isText);
  const closesAt = optional(body, 'closesAt', isText);
  const maxEdits = optional(body, 'maxEdits', isCount);
  const fields = optional(body, 'fields', isTexts);
  const categoryChanges = optional(body, 'categoryChanges', isChanges);
  const ruleTexts = optional(body, 'ruleTexts', isRuleTexts);
  if (![opensAt, closesAt, maxEdits, fields, categoryChanges, ruleTexts].every((item) => item.ok)) {
    return null;
  }
  const uploads = body.uploads;
  const view = parseDraftView(body.view);
  if (view === null || !isUploads(uploads)) return null;
  return {
    applicationNo,
    version,
    window: window as EditWindowState,
    held,
    cancelled,
    editsUsed,
    editsLeft,
    opensAt: opensAt.value,
    closesAt: closesAt.value,
    maxEdits: maxEdits.value,
    fields: fields.value?.map((id) => id),
    categoryChanges: categoryChanges.value?.map((item) => ({ from: item.from, to: [...item.to] })),
    ...(ruleTexts.value === undefined ? {} : { ruleTexts: ruleTexts.value }),
    uploads: uploads.map(({ slot, sizeBytes, contentType, checkedAt }) => ({
      slot,
      sizeBytes,
      contentType,
      checkedAt,
    })),
    view,
  };
}
