// The values of a section from the data of the form (R1-14): each in the type of its field, so the
// check in the browser and the API get the same body. An empty answer gives no key.
import { toAsciiDigits } from '@prb/ui';
import type { FieldConfig } from './display';

/** A number as the candidate types it; another text stays a text (the check gives wrong_type). */
const NUMBER = /^-?[0-9]+(\.[0-9]+)?$/;

function textOf(data: FormData, name: string): string {
  const value = data.get(name);
  return typeof value === 'string' ? value : '';
}

/** 1 digit gets a 0 in front; each other text (2 digits too) stays as it is. */
function twoDigits(text: string): string {
  return /^[0-9]$/.test(text) ? `0${text}` : text;
}

function valueOf(data: FormData, field: FieldConfig): unknown {
  switch (field.type) {
    case 'yes_no': {
      const text = textOf(data, field.id);
      if (text === 'true') return true;
      if (text === 'false') return false;
      return undefined;
    }
    case 'pick_list':
    case 'text': {
      const text = textOf(data, field.id);
      return text === '' ? undefined : text;
    }
    case 'number': {
      const text = toAsciiDigits(textOf(data, field.id));
      if (text === '') return undefined;
      return NUMBER.test(text) ? Number(text) : text;
    }
    case 'date': {
      const [day, month, year] = ['day', 'month', 'year'].map((part) =>
        toAsciiDigits(textOf(data, `${field.id}-${part}`)),
      );
      if (day === '' && month === '' && year === '') return undefined;
      return `${year ?? ''}-${twoDigits(month ?? '')}-${twoDigits(day ?? '')}`;
    }
  }
}

/** The body values of the visible fields of the section that are not from the profile. */
export function readSectionValues(
  data: FormData,
  fields: readonly FieldConfig[],
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const value = valueOf(data, field);
    // Each key is a field ID of a parsed configuration: never __proto__.
    if (value !== undefined) values[field.id] = value;
  }
  return values;
}
