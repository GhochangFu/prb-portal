// The types of a document template (R1-17 lead decision L3).

export type TemplateKind = 'application_pdf';

export type TemplateLanguage = 'en' | 'bn';

export interface TemplateText {
  html: string;
  css: string;
}

export interface DocumentTemplate {
  /** ^[a-z][a-z0-9_]{0,63}$ */
  code: string;
  /** An integer of 1 or more. */
  version: number;
  kind: TemplateKind;
  /**
   * The maker of the document model (R1-76, planner decision P1). Absent: 'standard'. R1-88:
   * 'legacy_lines' is the legacy layout with the lines of the drive file (`pdf_lines`).
   */
  model?: 'standard' | 'legacy' | 'legacy_lines';
  /** R1-153: the template prints the table of the documents of a drive version with details. */
  documents?: true;
  texts: Readonly<Record<TemplateLanguage, TemplateText>>;
}

export type TemplateProblemCode =
  | 'template_empty'
  | 'template_too_large'
  | 'script_not_allowed'
  | 'outside_link_not_allowed'
  | 'bad_placeholder'
  | 'raw_output_not_allowed'
  | 'unknown_field'
  | 'not_a_list'
  | 'not_an_image'
  | 'block_not_closed'
  | 'block_not_open'
  | 'nested_block_not_allowed';

/** path: 'html:<line>:<column>' or 'css:<line>:<column>' (from 1) of the start of the problem. */
export interface TemplateProblem {
  code: TemplateProblemCode;
  path: string;
}

export type TemplateValue = string | Uint8Array | readonly TemplateItem[];

export interface TemplateItem {
  readonly [name: string]: string | readonly TemplateItem[];
}

export interface TemplateData {
  readonly [name: string]: TemplateValue | { readonly [key: string]: string } | null | undefined;
}
