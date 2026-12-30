// The library of document templates (R1-17 lead decision L3, design conflict DC1): a frozen list in
// code. A template changes only through a pull request; R1-30 adds the editor.
import { checkTemplate } from '../template/check.js';
import type { DocumentTemplate, TemplateKind } from '../template/types.js';
import {
  LEGACY_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF_V2,
  LEGACY_APPLICATION_PDF_V4,
  LEGACY_APPLICATION_PDF_V8,
  LEGACY_LINES_APPLICATION_PDF,
  LEGACY_LINES_APPLICATION_PDF_V5,
  LEGACY_LINES_APPLICATION_PDF_V6,
  LEGACY_LINES_APPLICATION_PDF_V7,
  LEGACY_LINES_APPLICATION_PDF_V9,
  LEGACY_LINES_APPLICATION_PDF_V10,
} from './application-pdf-legacy.js';
import {
  STANDARD_APPLICATION_PDF,
  STANDARD_APPLICATION_PDF_V2,
  STANDARD_APPLICATION_PDF_V3,
} from './application-pdf-standard.js';

const CODE = /^[a-z][a-z0-9_]{0,63}$/;
const KINDS: readonly TemplateKind[] = ['application_pdf'];
const LANGUAGES = ['en', 'bn'] as const;
/** The model makers of the job (R1-76, planner decision P1; R1-88). Absent: 'standard'. */
const MODELS: readonly unknown[] = [undefined, 'standard', 'legacy', 'legacy_lines'];

/** Throws Error('duplicate_template' | 'invalid_template') with the code and version, never a text. */
export function validateLibrary(library: readonly DocumentTemplate[]): void {
  const seen = new Set<string>();
  for (const template of library) {
    const name = `${template.code} ${String(template.version)}`;
    const valid =
      CODE.test(template.code) &&
      Number.isSafeInteger(template.version) &&
      template.version >= 1 &&
      KINDS.includes(template.kind) &&
      MODELS.includes(template.model) &&
      LANGUAGES.every(
        (language) =>
          checkTemplate({ kind: template.kind, ...template.texts[language] }).length === 0,
      );
    if (!valid) throw new Error(`invalid_template: ${name}`);
    const key = `${template.kind} ${name}`;
    if (seen.has(key)) throw new Error(`duplicate_template: ${name}`);
    seen.add(key);
  }
}

// R1-22, owner answer Q13 (b) of 2026-12-18: version 2 of each code adds the line "Edited on
// <date>" to a PDF made after an edit. findTemplate gives the highest version, so each drive gets
// version 2 for each new PDF; version 1 stays here with its bytes (the pins of its tests).
export const LIBRARY: readonly DocumentTemplate[] = Object.freeze([
  STANDARD_APPLICATION_PDF,
  LEGACY_APPLICATION_PDF,
  STANDARD_APPLICATION_PDF_V2,
  LEGACY_APPLICATION_PDF_V2,
  // R1-88: the legacy layout with the lines of the drive file (model 'legacy_lines').
  LEGACY_LINES_APPLICATION_PDF,
  // R1-94: the legacy layout without the EWS line (`Category : EWS`); versions 1 and 2 stay.
  LEGACY_APPLICATION_PDF_V4,
  // R1-94: the lines template with the model of R1-94 (version 3 keeps its output).
  LEGACY_LINES_APPLICATION_PDF_V5,
  // R1-141: the lines template without the row of the profile community.
  LEGACY_LINES_APPLICATION_PDF_V6,
  // R1-142: the community of the drive beside the category.
  LEGACY_LINES_APPLICATION_PDF_V7,
  // R1-151: versions 4 and 7 with the fee lines only for an application that has a fee.
  LEGACY_APPLICATION_PDF_V8,
  LEGACY_LINES_APPLICATION_PDF_V9,
  // R1-153: the table of the documents, only for a drive version with details.
  STANDARD_APPLICATION_PDF_V3,
  LEGACY_LINES_APPLICATION_PDF_V10,
]);

validateLibrary(LIBRARY);

/**
 * The template of the code with the highest version, or undefined. A template with the model
 * 'legacy_lines' (R1-88) is found only with `lines: true`; then no other template is found. The
 * same rule for a template with the table of the documents (R1-153) and `documents: true`.
 */
export function findTemplate(
  kind: TemplateKind,
  code: string,
  library: readonly DocumentTemplate[] = LIBRARY,
  options: { lines?: boolean; documents?: boolean } = {},
): DocumentTemplate | undefined {
  let found: DocumentTemplate | undefined;
  // The kind is a union of 1 type now; a later item adds kinds.
  const wanted: string = kind;
  const lines = options.lines === true;
  const documents = options.documents === true;
  for (const template of library) {
    if (template.kind !== wanted || template.code !== code) continue;
    if ((template.model === 'legacy_lines') !== lines) continue;
    if ((template.documents === true) !== documents) continue;
    if (found === undefined || template.version > found.version) found = template;
  }
  return found;
}
