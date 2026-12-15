// The declaration of a drive (R1-16, lead decision L2, planner decisions P2 to P4). A drive file
// can give its own items; else the drive gets 1 of the default sets of 2024. The texts of a default
// set are the portal text keys `declaration.<set>.<id>` of packages/ui/i18n. A released set never
// changes its text: a new wording is a new set name (P3).
import type { DriveFacts } from '@prb/drives';
import { STANDARD_FIELDS } from '@prb/eligibility';
import type { RuleConfig } from '@prb/rules';
import type { DeclarationView } from './view-types.js';

/** The item IDs of the default declaration sets. */
export const DEFAULT_DECLARATION_SETS = {
  constable2024: ['a', 'b', 'c', 'd', 'e'],
  si2024: ['a', 'b', 'c', 'd', 'e', 'f'],
} as const;

/**
 * The declaration of a drive: the items of the drive file (source 'drive', set 'drive', each with
 * its text), else the default set (source 'default', text null): si2024 when the form has the
 * field STANDARD_FIELDS.paperLanguage, else constable2024. choiceField is null.
 */
export function declarationOf(
  facts: Pick<DriveFacts, 'declaration'>,
  rules: RuleConfig,
): DeclarationView {
  if (facts.declaration !== null) {
    return {
      source: 'drive',
      set: 'drive',
      items: facts.declaration.items.map((item) => ({
        id: item.id,
        text: { en: item.en, bn: item.bn },
        choiceField: null,
      })),
    };
  }
  const set = rules.form.fields.some((field) => field.id === STANDARD_FIELDS.paperLanguage)
    ? 'si2024'
    : 'constable2024';
  return {
    source: 'default',
    set,
    items: DEFAULT_DECLARATION_SETS[set].map((id) => ({ id, text: null, choiceField: null })),
  };
}
