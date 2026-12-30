// The body of PUT /candidate/v1/profile/personal from the fields of the personal form (R1-61
// P17). A field that the form hides is not sent: the husband's name only with the status married,
// the text of the religion only with the religion other. An empty text of a field that can be
// null is null.
import { OBC_CATEGORY, type PersonalInput } from '@prb/profile/rules';
import { textOf } from './formData';

export interface PersonalBody extends PersonalInput {
  version: number;
}

// The text of the field, or null for an empty text.
function optional(form: FormData, name: string): string | null {
  const text = textOf(form, name);
  return text === '' ? null : text;
}

/**
 * The body of PUT /profile/personal from the form. husbandName is null unless the marital status
 * is 'married'; religionOther is null unless the religion is 'other'; an empty text is null. The
 * 2 state keys are sent only when the form has the state field (R1-93). identity: the checked name
 * and date of birth, only when the form asks them (R1-152).
 */
export function personalBodyOf(
  form: FormData,
  version: number,
  identity: { name?: string; dateOfBirth?: string } = {},
): PersonalBody {
  const maritalStatus = optional(form, 'maritalStatus');
  const religion = optional(form, 'religion');
  const category = textOf(form, 'category');
  return {
    version,
    ...identity,
    fatherName: textOf(form, 'fatherName'),
    motherName: textOf(form, 'motherName'),
    gender: textOf(form, 'gender'),
    category,
    maritalStatus,
    husbandName: maritalStatus === 'married' ? optional(form, 'husbandName') : null,
    religion,
    religionOther: religion === 'other' ? optional(form, 'religionOther') : null,
    // R1-141: the form does not ask the community; a drive asks it in its own form. A community
    // of an older save is cleared, because the candidate cannot see it.
    community: null,
    // R1-142: only the category OBC has an OBC community.
    obcCommunity: category === OBC_CATEGORY ? optional(form, 'obcCommunity') : null,
    // R1-93 (owner answer Q7 b): the state of permanent residence and its confirmation, only when
    // the form has the state field (no locked state yet).
    ...(form.has('permanentStateCode')
      ? {
          permanentStateCode: optional(form, 'permanentStateCode'),
          confirmPermanentStateCode: optional(form, 'confirmPermanentStateCode'),
        }
      : {}),
  };
}
