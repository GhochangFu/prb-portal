// The body of PUT /candidate/v1/profile/personal from the fields of the personal form (R1-61
// P17). A field that the form hides is not sent: the husband's name only with the status married,
// the text of the religion only with the religion other. An empty text of a field that can be
// null is null.
import type { PersonalInput } from '@prb/profile/rules';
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
 * is 'married'; religionOther is null unless the religion is 'other'; an empty text is null.
 */
export function personalBodyOf(form: FormData, version: number): PersonalBody {
  const maritalStatus = optional(form, 'maritalStatus');
  const religion = optional(form, 'religion');
  return {
    version,
    fatherName: textOf(form, 'fatherName'),
    motherName: textOf(form, 'motherName'),
    gender: textOf(form, 'gender'),
    category: textOf(form, 'category'),
    maritalStatus,
    husbandName: maritalStatus === 'married' ? optional(form, 'husbandName') : null,
    religion,
    religionOther: religion === 'other' ? optional(form, 'religionOther') : null,
    community: optional(form, 'community'),
  };
}
