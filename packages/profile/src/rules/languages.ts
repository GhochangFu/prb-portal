// The rules of the language list: 0 to 10 items, 1 item for each language.
import type { Ability, FieldError, Language, RuleResult } from './codes.js';
import { ABILITIES, LANGUAGES, LIMITS } from './codes.js';
import { checkChoice } from './text.js';

export interface LanguageItem {
  language: Language;
  ability: Ability;
}

export function checkLanguages(
  items: readonly { language: string; ability: string }[],
): RuleResult<LanguageItem[]> {
  if (items.length > LIMITS.items)
    return { ok: false, fields: [{ path: 'items', code: 'too_many' }] };
  const fields: FieldError[] = [];
  const values: LanguageItem[] = [];
  const seen = new Set<Language>();
  items.forEach((item, index) => {
    const path = `items.${index}`;
    const language = checkChoice(item.language, LANGUAGES);
    if (!language.ok) {
      fields.push({ path: `${path}.language`, code: language.code });
    } else if (seen.has(language.value)) {
      fields.push({ path: `${path}.language`, code: 'duplicate' });
    } else {
      seen.add(language.value);
    }
    const ability = checkChoice(item.ability, ABILITIES);
    if (!ability.ok) fields.push({ path: `${path}.ability`, code: ability.code });
    if (language.ok && ability.ok)
      values.push({ language: language.value, ability: ability.value });
  });
  return fields.length > 0 ? { ok: false, fields } : { ok: true, value: values };
}
