// The full HTML document of an application PDF: the fonts, the CSS of the template and the body of
// the template with the model and the 2 images.
import type { Lang } from '@prb/ui/text';
import { fontFaceCss } from './fonts.js';
import type {
  LegacyApplicationDocumentModel,
  LegacyLinesApplicationDocumentModel,
} from './legacy/model.js';
import type { ApplicationDocumentModel } from './model.js';
import { escapeHtml, renderTemplate } from './template/render.js';
import type { DocumentTemplate } from './template/types.js';

/** The full HTML document of an application PDF. Throws TemplateError (it never logs). */
export function applicationHtmlOf(input: {
  template: DocumentTemplate;
  language: Lang;
  model:
    ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel;
  images: { photo: Uint8Array; signature: Uint8Array };
}): string {
  const text = input.template.texts[input.language];
  const body = renderTemplate(
    { kind: input.template.kind, html: text.html, css: text.css },
    { ...input.model, photo: input.images.photo, signature: input.images.signature },
  );
  // The title is the label of the form (the a11y review): the metadata of the PDF holds no name.
  const title = escapeHtml(input.model.label.title ?? '');
  return `<!doctype html><html lang="${input.language}"><head><meta charset="utf-8"><title>${title}</title><style>${fontFaceCss()}${text.css}</style></head><body>${body}</body></html>`;
}
