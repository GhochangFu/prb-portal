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
export { labelsOf } from './labels.js';
export { documentModelOf, DRAFT_TEXT, sourceDigestOf } from './model.js';
export type { ApplicationDocumentModel } from './model.js';
export {
  PAGE_2_LINES_LIMITS,
  legacyDocumentModelOf,
  legacyLinesDocumentModelOf,
  legacyPagesTextOf,
} from './legacy/model.js';
export type {
  LegacyApplicationDocumentModel,
  LegacyLinesApplicationDocumentModel,
  LegacyLinesModelOptions,
  LegacyModelOptions,
} from './legacy/model.js';
export { LegacyFormError } from './legacy/errors.js';
export type { LegacyFormErrorCode } from './legacy/errors.js';
export { fontFaceCss, PDF_FONT_FILES } from './fonts.js';
export { applicationHtmlOf } from './html.js';
export { documentKeyOf } from './keys.js';
export { loadDocumentsConfig } from './config.js';
export type { DocumentsConfig } from './config.js';
export { PdfRenderError } from './renderer.js';
export type { PdfRenderer, PdfRenderErrorCode } from './renderer.js';
export { createChromiumRenderer } from './chromium-renderer.js';
export type { ChromiumRendererOptions } from './chromium-renderer.js';
export { readCurrentDocument } from './jobs/rows.js';
