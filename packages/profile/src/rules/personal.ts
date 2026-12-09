// The rules of the personal details: the names of the father and of the mother, the gender and
// the category.
import type { Category, FieldError, Gender, RuleResult } from './codes.js';
import { CATEGORIES, GENDERS } from './codes.js';
import { checkName } from './name.js';
import { checkChoice } from './text.js';

export interface PersonalValues {
  fatherName: string;
  motherName: string;
  gender: Gender;
  category: Category;
}

export function checkPersonal(input: {
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
}): RuleResult<PersonalValues> {
  const fields: FieldError[] = [];
  const fatherName = checkName(input.fatherName);
  if (!fatherName.ok) fields.push({ path: 'fatherName', code: fatherName.code });
  const motherName = checkName(input.motherName);
  if (!motherName.ok) fields.push({ path: 'motherName', code: motherName.code });
  const gender = checkChoice(input.gender, GENDERS);
  if (!gender.ok) fields.push({ path: 'gender', code: gender.code });
  const category = checkChoice(input.category, CATEGORIES);
  if (!category.ok) fields.push({ path: 'category', code: category.code });
  if (!fatherName.ok || !motherName.ok || !gender.ok || !category.ok) return { ok: false, fields };
  return {
    ok: true,
    value: {
      fatherName: fatherName.value,
      motherName: motherName.value,
      gender: gender.value,
      category: category.value,
    },
  };
}
