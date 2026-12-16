// @prb/documents: document templates and the application PDF (R1-17).
export { checkTemplate, TEMPLATE_MAX_BYTES } from './template/check.js';
export { DOCUMENT_FIELDS } from './template/fields.js';
export type { FieldSpec } from './template/fields.js';
export { escapeHtml, renderTemplate, TemplateError } from './template/render.js';
export type { TemplateErrorCode } from './template/render.js';
export type {
  DocumentTemplate,
  TemplateData,
  TemplateItem,
  TemplateKind,
  TemplateLanguage,
  TemplateProblem,
  TemplateProblemCode,
  TemplateText,
  TemplateValue,
} from './template/types.js';
export { findTemplate, LIBRARY, validateLibrary } from './library/index.js';
