// The rules of the personal details: the names of the father and of the mother, the gender, the
// category, the marital status, the husband's name, the religion and the community.
import type {
  Category,
  Community,
  FieldError,
  Gender,
  MaritalStatus,
  Religion,
  RuleResult,
} from './codes.js';
import {
  CATEGORIES,
  COMMUNITIES,
  GENDERS,
  LIMITS,
  MARITAL_STATUSES,
  RAJBANSI_CATEGORY,
  RELIGIONS,
} from './codes.js';
import { checkName } from './name.js';
import { OBC_CATEGORY, isObcCommunity, type ObcCommunity } from './obc-communities.js';
import { checkResidenceState } from './state-category.js';
import { checkChoice, checkText } from './text.js';

export interface PersonalInput {
  fatherName: string;
  motherName: string;
  gender: string;
  category: string;
  maritalStatus: string | null;
  husbandName: string | null;
  religion: string | null;
  religionOther: string | null;
  community: string | null;
  /** R1-142: the OBC community; absent (a body from before R1-142) is the same as null. */
  obcCommunity?: string | null | undefined;
  /** R1-93: the state of permanent residence; absent or null: no change of the stored state. */
  permanentStateCode?: string | null | undefined;
  /** R1-93: the confirmation of the state (the same state). */
  confirmPermanentStateCode?: string | null | undefined;
}

export interface PersonalValues {
  fatherName: string;
  motherName: string;
  gender: Gender;
  category: Category;
  maritalStatus: MaritalStatus;
  husbandName: string | null;
  religion: Religion | null;
  religionOther: string | null;
  community: Community | null;
  /** R1-142: set only with the category OBC, and then always set. */
  obcCommunity: ObcCommunity | null;
}

// A value of a list that can be null: null stays null. undefined: an error was added.
function checkOptionalChoice<T extends string>(
  input: string | null,
  list: readonly T[],
  path: string,
  fields: FieldError[],
): T | null | undefined {
  if (input === null) return null;
  // The empty text is not in the list: value_not_allowed, not required.
  const value = list.find((item) => item === input);
  if (value === undefined) {
    fields.push({ path, code: 'value_not_allowed' });
    return undefined;
  }
  return value;
}

// The husband's name: not allowed when unmarried, else the name rule with the length of 45.
function checkHusbandName(
  input: string | null,
  maritalStatus: string | null,
  fields: FieldError[],
): string | null | undefined {
  if (input === null) return null;
  if (maritalStatus === 'unmarried') {
    fields.push({ path: 'husbandName', code: 'not_allowed' });
    return undefined;
  }
  const name = checkName(input, LIMITS.husbandName);
  if (name.ok) return name.value;
  fields.push({ path: 'husbandName', code: name.code });
  return undefined;
}

// The text of the religion other: required with other, not allowed with another religion.
function checkReligionOther(
  input: string | null,
  religion: string | null,
  fields: FieldError[],
): string | null | undefined {
  if (religion === 'other') {
    const text = input === null ? null : checkText(input, LIMITS.religionOther);
    if (text === null) {
      fields.push({ path: 'religionOther', code: 'required' });
      return undefined;
    }
    if (text.ok) return text.value;
    fields.push({ path: 'religionOther', code: text.code });
    return undefined;
  }
  if (input === null) return null;
  fields.push({ path: 'religionOther', code: 'not_allowed' });
  return undefined;
}

// R1-142: the OBC community: required with OBC, not allowed with another category. With a category
// that is not valid, only the list check runs.
function checkObcCommunity(
  input: string | null,
  category: Category | null,
  fields: FieldError[],
): ObcCommunity | null | undefined {
  const path = 'obcCommunity';
  if (input === null) {
    if (category !== OBC_CATEGORY) return null;
    fields.push({ path, code: 'required' });
    return undefined;
  }
  if (category !== null && category !== OBC_CATEGORY) {
    fields.push({ path, code: 'not_allowed' });
    return undefined;
  }
  if (isObcCommunity(input)) return input;
  fields.push({ path, code: 'value_not_allowed' });
  return undefined;
}

/** R1-93: the stored values that the rules of the personal details read. */
export interface PersonalContext {
  /**
   * The locked state of permanent residence (lockedStateOf); null: no stored state. undefined:
   * the stored state is not known (the API checks the state after the read of the row), so the
   * state rules do not run.
   */
  permanentStateCode?: string | null;
}

export function checkPersonal(
  input: PersonalInput,
  context: PersonalContext = {},
): RuleResult<PersonalValues> {
  const fields: FieldError[] = [];
  const fatherName = checkName(input.fatherName);
  if (!fatherName.ok) fields.push({ path: 'fatherName', code: fatherName.code });
  const motherName = checkName(input.motherName);
  if (!motherName.ok) fields.push({ path: 'motherName', code: motherName.code });
  const gender = checkChoice(input.gender, GENDERS);
  if (!gender.ok) fields.push({ path: 'gender', code: gender.code });
  const category = checkChoice(input.category, CATEGORIES);
  if (!category.ok) fields.push({ path: 'category', code: category.code });
  // R1-93: the state of residence (its confirmation, the lock) and the UR rule of another state.
  // The UR rule runs only with a valid category.
  if (context.permanentStateCode !== undefined) {
    fields.push(
      ...checkResidenceState(
        input,
        context.permanentStateCode,
        category.ok ? category.value : null,
      ),
    );
  }
  const maritalStatus =
    input.maritalStatus === null
      ? ({ ok: false, code: 'required' } as const)
      : checkChoice(input.maritalStatus, MARITAL_STATUSES);
  if (!maritalStatus.ok) fields.push({ path: 'maritalStatus', code: maritalStatus.code });
  const husbandName = checkHusbandName(input.husbandName, input.maritalStatus, fields);
  const religion = checkOptionalChoice(input.religion, RELIGIONS, 'religion', fields);
  const religionOther = checkReligionOther(input.religionOther, input.religion, fields);
  const community = checkOptionalChoice(input.community, COMMUNITIES, 'community', fields);
  const obcCommunity = checkObcCommunity(
    input.obcCommunity ?? null,
    category.ok ? category.value : null,
    fields,
  );
  // The community rule runs only with a valid category.
  if (community === 'rajbansi' && category.ok && category.value !== RAJBANSI_CATEGORY) {
    fields.push({ path: 'community', code: 'community_category' });
  }
  if (
    !fatherName.ok ||
    !motherName.ok ||
    !gender.ok ||
    !category.ok ||
    !maritalStatus.ok ||
    husbandName === undefined ||
    religion === undefined ||
    religionOther === undefined ||
    community === undefined ||
    obcCommunity === undefined ||
    fields.length > 0
  ) {
    return { ok: false, fields };
  }
  return {
    ok: true,
    value: {
      fatherName: fatherName.value,
      motherName: motherName.value,
      gender: gender.value,
      category: category.value,
      maritalStatus: maritalStatus.value,
      husbandName,
      religion,
      religionOther,
      community,
      obcCommunity,
    },
  };
}
