// R1-22 (planner decision P22): the state text of the edit page and the rule that the page has
// inputs. Pure functions of the EditView.
import { formatDateTime, formatNumber, t, type Lang } from '@prb/ui';
import type { EditView } from '../../../lib/edit-view';

/** true when the page has the inputs: the window is open, an edit is left, no hold, not cancelled. */
export function isEditable(edit: EditView): boolean {
  return (
    edit.window === 'open' &&
    !edit.held &&
    !edit.cancelled &&
    edit.editsLeft > 0 &&
    (edit.fields?.length ?? 0) > 0
  );
}

function leftText(lang: Lang, edit: EditView): string {
  const count = formatNumber(edit.editsLeft, lang);
  if (edit.editsUsed === 0) {
    return edit.editsLeft === 1 ? t(lang, 'edit.left.one') : t(lang, 'edit.left.many', { count });
  }
  return edit.editsLeft === 1
    ? t(lang, 'edit.left.oneMore')
    : t(lang, 'edit.left.manyMore', { count });
}

/** The state text of the page; null for a drive with no edit window. */
export function editStateTextOf(lang: Lang, edit: EditView): string | null {
  if (edit.window === 'none') return null;
  if (edit.cancelled) return t(lang, 'edit.error.unavailable');
  if (edit.held) return t(lang, 'edit.held');
  const date = (value: string | undefined): string =>
    value === undefined ? '' : formatDateTime(value, lang);
  if (edit.window === 'not_open') return t(lang, 'edit.notOpen', { date: date(edit.opensAt) });
  if (edit.window === 'closed') return t(lang, 'edit.closed', { date: date(edit.closesAt) });
  if (edit.editsLeft <= 0) return t(lang, 'edit.used');
  return `${leftText(lang, edit)} ${t(lang, 'edit.closesOn', { date: date(edit.closesAt) })}`;
}
