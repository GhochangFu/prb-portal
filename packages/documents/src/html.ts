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

// R1-153: the mark of a draft PDF. A fixed box is printed again on each page. It is not a part of a
// template, so no template version changes and the final PDF keeps its bytes.
const DRAFT_CSS =
  '.draft-mark{position:fixed;top:0;left:0;width:100%;height:100%;display:flex;align-items:center;' +
  'justify-content:center;pointer-events:none;z-index:1000}' +
  '.draft-mark span{transform:rotate(-35deg);font:700 44pt sans-serif;white-space:nowrap;' +
  'color:rgba(190,20,20,.24);border:3pt solid rgba(190,20,20,.24);padding:4mm 8mm}';
const DRAFT_MARK = '<div class="draft-mark"><span>DRAFT - NOT SUBMITTED</span></div>';

/** The full HTML document of an application PDF. Throws TemplateError (it never logs). */
export function applicationHtmlOf(input: {
  template: DocumentTemplate;
  language: Lang;
  model:
    ApplicationDocumentModel | LegacyApplicationDocumentModel | LegacyLinesApplicationDocumentModel;
  images: { photo: Uint8Array; signature: Uint8Array };
  /** R1-153: the draft PDF before the submit: DRAFT_MARK on each page. */
  draft?: boolean;
}): string {
  const text = input.template.texts[input.language];
  const body = renderTemplate(
    { kind: input.template.kind, html: text.html, css: text.css },
    { ...input.model, photo: input.images.photo, signature: input.images.signature },
  );
  // The title is the label of the form (the a11y review): the metadata of the PDF holds no name.
  const title = escapeHtml(input.model.label.title ?? '');
  const draft = input.draft === true;
  const draftCss = draft ? `<style data-draft>${DRAFT_CSS}</style>` : '';
  return `<!doctype html><html lang="${input.language}"><head><meta charset="utf-8"><title>${title}</title><style>${fontFaceCss()}${text.css}</style>${draftCss}</head><body>${body}${draft ? DRAFT_MARK : ''}</body></html>`;
}
