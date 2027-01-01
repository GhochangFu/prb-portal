// The changes of 1 section of the compare view (R1-29): the item, the change, the value before and
// the value after. No cell shows raw JSON or a list index: an object or a list is a short text, a
// fee is in rupees (formatFee), a date-time is in IST (formatIstDateTime), and a Bengali text is in
// an element with lang="bn".
import { ConsoleTable } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type { CompareChange, CompareView } from '../../lib/admin-api.server';
import { formatChangeValue, formatFee, formatIstDateTime } from '../../lib/drive-view';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT, wordOf } from '../../lib/messages';

export type SectionKey = keyof CompareView['sections'];

// A date-time of the configuration (for example 2024-03-31T23:59:59+05:30).
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

// A fee path: the fee rules and the e-Sahaj charge.
function isFeePath(path: string): boolean {
  return path.startsWith('rules.fee.') || path === 'esahaj.chargePaise';
}

/** The text of a value of a change in its section. */
function valueCell(section: SectionKey, path: string, value: unknown): ReactNode {
  if (
    section === 'fees' &&
    isFeePath(path) &&
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= 0
  ) {
    return formatFee(value);
  }
  if (section === 'dates' && typeof value === 'string' && DATE_TIME.test(value)) {
    return formatIstDateTime(value);
  }
  const shown = formatChangeValue(value);
  return shown.lang === undefined ? shown.text : <span lang={shown.lang}>{shown.text}</span>;
}

/**
 * The part of the path after the item, as a short name with no list index: for example
 * `label.bn` for `rules.form.fields[3].label.bn` and `chargePaise` for `esahaj.chargePaise`.
 */
function detailOf(path: string): string {
  const index = /^[^[]*\[\d+\]/.exec(path);
  const rest =
    index === null ? path.slice(path.split(/[.[]/)[0]?.length ?? 0) : path.slice(index[0].length);
  return rest.replace(/^\./, '').replace(/\[(\d+)\]/g, ' $1');
}

function itemCell(change: CompareChange): ReactNode {
  const detail = detailOf(change.path);
  const item = change.item.replace(/\[(\d+)\]/g, ' $1');
  return detail === '' ? (
    item
  ) : (
    <>
      {item}
      <br />
      <span className="rb-muted">{detail}</span>
    </>
  );
}

export function ChangeTable({
  section,
  changes,
  from,
  to,
}: {
  section: SectionKey;
  changes: readonly CompareChange[];
  from: number;
  to: number;
}): ReactElement {
  return (
    <ConsoleTable
      caption={DRIVE_TEXT.changesCaption(DRIVE_WORDS.section[section], from, to)}
      columns={[
        { key: 'item', label: DRIVE_TEXT.itemColumn },
        { key: 'change', label: DRIVE_TEXT.changeColumn },
        { key: 'before', label: DRIVE_TEXT.beforeColumn },
        { key: 'after', label: DRIVE_TEXT.afterColumn },
      ]}
      rows={changes.map((change) => ({
        item: itemCell(change),
        change: wordOf(DRIVE_WORDS.change, change.change, DRIVE_WORDS.change.changed),
        before:
          change.change === 'added' ? TEXT.notSet : valueCell(section, change.path, change.old),
        after:
          change.change === 'removed' ? TEXT.notSet : valueCell(section, change.path, change.new),
      }))}
    />
  );
}
