// The control and the grid span of a field of the application form (R1-59, revamp §6.4): the
// field type, the length of a text, the options that the view permits and the control give the
// span through fieldSpan of @prb/ui. No layout code reads a field ID of a drive, and a `span` key
// of the configuration is not read.
import {
  communityFieldOf,
  conditionFields,
  isOptionAllowed,
  type DraftView,
} from '@prb/application/form';
import { fieldSpan, type FieldSpan } from '@prb/ui';
import { isProfileField, type FieldConfig } from './display';

/** A list of this many options or fewer shows as radios; a longer list is a select. */
export const MAX_RADIOS = 6;

/** The options of a pick_list that the view permits (`view.allowedOptions`), in the order of the configuration. */
export function shownOptions(field: FieldConfig, view: DraftView): readonly { code: string }[] {
  if (field.type !== 'pick_list') return [];
  const allowed = Object.hasOwn(view.allowedOptions, field.id)
    ? view.allowedOptions[field.id]
    : undefined;
  // R1-93: an option that the value of the `limitBy` field (the drive category) does not allow is
  // hidden. With no value the engine cannot decide, so the option shows.
  const limit =
    field.limitBy !== undefined && Object.hasOwn(view.values, field.limitBy)
      ? view.values[field.limitBy]
      : undefined;
  return field.options.filter(
    (option) =>
      (allowed === undefined || allowed.includes(option.code)) && isOptionAllowed(option, limit),
  );
}

/** 'radios' for a pick_list with MAX_RADIOS shown options or fewer; else 'select'. */
export function controlOf(field: FieldConfig, view: DraftView): 'radios' | 'select' {
  return field.type === 'pick_list' && shownOptions(field, view).length <= MAX_RADIOS
    ? 'radios'
    : 'select';
}

/** true when an answer of the field shows or hides another field of its section (R1-141). */
function leadsOthers(field: FieldConfig, view: DraftView): boolean {
  return view.form.fields.some(
    (other) => other.section === field.section && conditionFields(other.showIf).includes(field.id),
  );
}

/**
 * fieldSpan of @prb/ui with the type, the maxLength of a text, the shown options and the control.
 * R1-141: also the length of the English label and help text (1 layout for the 2 languages), and if the radios show
 * more fields. A field of `view.fromProfile` has the control 'select' (it shows as 1 line of text).
 */
export function spanOf(field: FieldConfig, view: DraftView): FieldSpan {
  const fromProfile = isProfileField(view, field.id);
  // R1-142: the category (1 column) and the community of the drive (2 columns) fill 1 row.
  if (field.id === communityFieldOf(view.form.fields)) return 2;
  return fieldSpan({
    type: field.type,
    maxLength: field.type === 'text' ? field.maxLength : undefined,
    options: shownOptions(field, view),
    control: fromProfile ? 'select' : controlOf(field, view),
    labelLength: field.label.en.length,
    // The help text of a profile value is under the value and moves no box.
    helpLength: fromProfile ? undefined : field.help?.en.length,
    leads: leadsOthers(field, view),
  });
}

/**
 * true when the choices of a radio list lay out in rows (`ChoiceGroup` `inline`): a radio list of
 * more than 1 column (more than 4 shown options: the full row, revamp §6.4), so that the group takes
 * about 2 rows of the grid and not 1 line for each option.
 */
export function inlineChoices(field: FieldConfig, view: DraftView): boolean {
  return controlOf(field, view) === 'radios' && spanOf(field, view) > 1;
}
