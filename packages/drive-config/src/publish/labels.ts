// The labels of the fields and of the documents of a configuration (R1-29, owner answer Q8): the
// console shows them in place of the IDs in the table of the test candidates. Each label has an
// English and a Bengali text (the loader checks both).
import type { LoadedDriveConfig } from './types.js';

export interface LabelText {
  en: string;
  bn: string;
}

/** The labels by ID. An ID that is not in the configuration has no entry. */
export interface ConfigLabels {
  fields: Record<string, LabelText>;
  documents: Record<string, LabelText>;
}

/**
 * The labels of each field and each document of a loaded configuration, as new objects (a change
 * of the result does not change the configuration). Object.fromEntries makes own entries only.
 */
export function labelsOf(config: LoadedDriveConfig): ConfigLabels {
  const copy = (label: LabelText): LabelText => ({ en: label.en, bn: label.bn });
  return {
    fields: Object.fromEntries(
      config.rules.form.fields.map((field) => [field.id, copy(field.label)]),
    ),
    documents: Object.fromEntries(
      config.rules.documents.map((document) => [document.id, copy(document.label)]),
    ),
  };
}
