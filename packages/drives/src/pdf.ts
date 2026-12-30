// R1-88 (owner answer EFR-Q15 of 2026-12-21): the optional key `pdf` of a drive file. It gives the
// lines and the examination rows that the legacy application PDF (R1-76) prints, their order, and
// a label in English and in Bengali for each line. A file with no key `pdf` gets the PDF of R1-76.
// `checkPdf` checks the form of the key; `checkPdfFields` checks the meaning of each line against
// the form fields of the rules (the loader calls it after the rules). 1 error for 1 fault.
import type { RuleConfig } from '@prb/rules';
import { EDIT_PROFILE_FIELDS } from './edit-window.js';
import { childPath, echo } from './errors.js';
import type { ErrorList } from './errors.js';
import { checkKeys, codePoints, isObject, required } from './facts.js';
import type { JsonObject } from './facts.js';
import type { Json } from './json.js';
import { DRIVE_LIMITS, PDF_EXAMINATIONS } from './limits.js';
import type { PdfExamination, PdfFacts, PdfLineFacts } from './types.js';

const PDF_KEYS = ['lines', 'examinations'];
const LINE_KEYS = ['field', 'label', 'hidden'];
const LABEL_KEYS = ['en', 'bn'];
const HIDDEN_RULES: readonly Json[] = ['not_applicable', 'omit'];

/** True when the text has a control character of C0 (U+0000 to U+001F) or DEL (U+007F). */
function hasControl(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit <= 0x1f || unit === 0x7f) {
      return true;
    }
  }
  return false;
}

/** The largest count of lines of a block with this count of examination rows: 25 - 7 * (n - 1). */
export function maxPdfLines(examinations: number): number {
  return DRIVE_LIMITS.pdfLines - DRIVE_LIMITS.pdfLinesPerExamination * (examinations - 1);
}

/** 1 text of a label: 1 to 50 code points, no space at the start or the end, no control. */
function checkLabelText(
  label: JsonObject,
  key: 'en' | 'bn',
  path: string,
  errors: ErrorList,
): string | undefined {
  // Owner answer OQ-4 (b) of #119: `bn` is optional; when it is given, the same checks apply.
  const value = key === 'bn' ? label.bn : required(label, key, path, errors);
  if (value === undefined) {
    return undefined;
  }
  const at = childPath(path, key);
  if (typeof value !== 'string') {
    errors.add(at, 'invalid_value');
    return undefined;
  }
  if (value.trim() === '') {
    errors.add(at, 'missing_label');
    return undefined;
  }
  if (value.trim() !== value || hasControl(value)) {
    errors.add(at, 'invalid_value');
    return undefined;
  }
  const max = DRIVE_LIMITS.pdfLabelLength;
  if (value.length > 2 * max || codePoints(value) > max) {
    errors.add(at, 'too_long', { max });
    return undefined;
  }
  return value;
}

/** The label of a line: `en` (required) and `bn` (optional). */
function checkLabel(
  entry: JsonObject,
  path: string,
  errors: ErrorList,
): { en: string; bn?: string } | undefined {
  const value = required(entry, 'label', path, errors);
  if (value === undefined) {
    return undefined;
  }
  const at = childPath(path, 'label');
  if (!isObject(value)) {
    errors.add(at, 'invalid_value');
    return undefined;
  }
  checkKeys(value, LABEL_KEYS, at, errors);
  const before = errors.size;
  const en = checkLabelText(value, 'en', at, errors);
  const bn = checkLabelText(value, 'bn', at, errors);
  if (en === undefined || errors.size !== before) {
    return undefined;
  }
  return bn === undefined ? { en } : { en, bn };
}

/** 1 entry of `lines`. `undefined` when it has an error. */
function checkLine(entry: Json, path: string, errors: ErrorList): PdfLineFacts | undefined {
  if (!isObject(entry)) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  const before = errors.size;
  checkKeys(entry, LINE_KEYS, path, errors);
  const field = required(entry, 'field', path, errors);
  if (field !== undefined && (typeof field !== 'string' || field === '')) {
    errors.add(childPath(path, 'field'), 'invalid_value');
  }
  const label = checkLabel(entry, path, errors);
  const hidden = entry.hidden === undefined ? 'not_applicable' : entry.hidden;
  if (!HIDDEN_RULES.includes(hidden)) {
    errors.add(childPath(path, 'hidden'), 'invalid_value');
  }
  if (errors.size !== before || typeof field !== 'string' || label === undefined) {
    return undefined;
  }
  return { field, label, hidden: hidden as PdfLineFacts['hidden'] };
}

/** The key `pdf.lines`: 1 to 25 entries. `undefined` when it has an error. */
function checkLines(pdf: JsonObject, errors: ErrorList): PdfLineFacts[] | undefined {
  const value = required(pdf, 'lines', 'pdf', errors);
  if (value === undefined) {
    return undefined;
  }
  if (!Array.isArray(value) || value.length === 0 || value.length > DRIVE_LIMITS.pdfLines) {
    // The entries of a list of a wrong size are not checked (1 error for 1 fault).
    errors.add('pdf.lines', 'invalid_value');
    return undefined;
  }
  const lines: PdfLineFacts[] = [];
  value.forEach((entry, index) => {
    const line = checkLine(entry, `pdf.lines[${String(index)}]`, errors);
    if (line !== undefined) {
      lines.push(line);
    }
  });
  return lines.length === value.length ? lines : undefined;
}

/** The key `pdf.examinations`: 1 to 4 known names, no repeat. Absent: the 4 names in order. */
function checkExaminations(pdf: JsonObject, errors: ErrorList): PdfExamination[] | undefined {
  const value = pdf.examinations;
  if (value === undefined) {
    return [...PDF_EXAMINATIONS];
  }
  const path = 'pdf.examinations';
  if (!Array.isArray(value) || value.length === 0 || value.length > PDF_EXAMINATIONS.length) {
    errors.add(path, 'invalid_value');
    return undefined;
  }
  const known: readonly Json[] = PDF_EXAMINATIONS;
  const seen = new Set<Json>();
  const before = errors.size;
  value.forEach((entry, index) => {
    const at = `${path}[${String(index)}]`;
    if (!known.includes(entry)) {
      errors.add(at, 'invalid_value');
    } else if (seen.has(entry)) {
      errors.add(at, 'duplicate');
    }
    seen.add(entry);
  });
  return errors.size === before ? (value as PdfExamination[]) : undefined;
}

/**
 * The key `pdf` (R1-88): `null` when it is absent, `undefined` when it has an error. The check of
 * the template (`needs_legacy_template`) is in `checkFacts`, which has the result of `templates`.
 */
export function checkPdf(root: JsonObject, errors: ErrorList): PdfFacts | null | undefined {
  const value = root.pdf;
  if (value === undefined) {
    return null;
  }
  if (!isObject(value)) {
    errors.add('pdf', 'invalid_value');
    return undefined;
  }
  const before = errors.size;
  checkKeys(value, PDF_KEYS, 'pdf', errors);
  const lines = checkLines(value, errors);
  const examinations = checkExaminations(value, errors);
  if (lines !== undefined && examinations !== undefined) {
    const max = maxPdfLines(examinations.length);
    if (lines.length > max) {
      errors.add('pdf.lines', 'too_many_lines', { max });
    }
  }
  if (errors.size !== before || lines === undefined || examinations === undefined) {
    return undefined;
  }
  return { lines, examinations };
}

/**
 * The meaning of each line against the form fields of the rules (R1-88). For each line, the first
 * rule that applies: not a form field (`unknown_field`); a field of the fixed part of the layout,
 * which also goes into the security marks, or a detail of a document (`fixed_field`); the field of an earlier valid line
 * (`duplicate`); a `text` field with a `maxLength` of more than `pdfTextLineLength` code points
 * (`text_too_long` with `{ max }`).
 */
export function checkPdfFields(
  rules: RuleConfig | null,
  pdf: PdfFacts | null,
  errors: ErrorList,
): void {
  if (rules === null || pdf === null) {
    return;
  }
  const fields = new Map(rules.form.fields.map((field) => [field.id, field]));
  const fixed = new Set<string>([EDIT_PROFILE_FIELDS.gender, EDIT_PROFILE_FIELDS.category]);
  if (rules.age !== undefined) {
    fixed.add(rules.age.birthDateField);
  }
  // R1-153: the table of the documents prints the details.
  for (const id of rules.documents.flatMap((document) => document.details ?? [])) fixed.add(id);
  const listed = new Set<string>();
  pdf.lines.forEach((line, index) => {
    const at = `pdf.lines[${String(index)}].field`;
    if (!fields.has(line.field)) {
      const field = echo(line.field);
      errors.add(at, 'unknown_field', field === undefined ? {} : { field });
    } else if (fixed.has(line.field)) {
      errors.add(at, 'fixed_field');
    } else if (listed.has(line.field)) {
      errors.add(at, 'duplicate');
    } else {
      listed.add(line.field);
      const field = fields.get(line.field);
      const max = DRIVE_LIMITS.pdfTextLineLength;
      if (field?.type === 'text' && field.maxLength > max) {
        errors.add(at, 'text_too_long', { max });
      }
    }
  });
}
