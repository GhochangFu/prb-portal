// The basic data of a configuration draft as text (R1-108), for a reader who cannot change it. A
// draft can have values that the check refuses (decision P14): such a value shows as it is stored.
import { formatDate, formatNumber, formatPaise, ReviewList } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import { fieldLabel, istInputOf, paiseToRupees, type DraftBasic } from '../../lib/draft-view';
import { formatIstDateTime } from '../../lib/drive-view';
import { LangText } from '../drives/VersionTable';
import './drive-drafts.css';

interface Row {
  label: string;
  value: ReactNode;
}

const text = (value: string): ReactNode =>
  value === '' ? DRAFT_TEXT.notSet : <LangText text={value} />;
const yesNo = (value: boolean): string => (value ? DRAFT_TEXT.yes : DRAFT_TEXT.no);
const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

// Date makes 2 March from 2024-02-31: only a day of the calendar gets the long form.
function isCalendarDay(value: string): boolean {
  const day = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(value);
}

function time(stored: string): ReactNode {
  const good = istInputOf(stored) !== '' && isCalendarDay(stored.slice(0, 10));
  const shown = good ? formatIstDateTime(stored) : DRAFT_TEXT.notSet;
  return shown === DRAFT_TEXT.notSet ? text(stored) : shown;
}

function date(stored: string): ReactNode {
  return /^\d{4}-\d{2}-\d{2}$/.test(stored) && isCalendarDay(stored)
    ? formatDate(stored)
    : text(stored);
}

function count(value: number | null): string {
  if (value === null) return DRAFT_TEXT.notSet;
  return isCount(value) ? formatNumber(value) : String(value);
}

function amount(paise: number | null): string {
  if (paise === null) return DRAFT_TEXT.notSet;
  return isCount(paise) ? formatPaise(paise) : paiseToRupees(paise);
}

function editWindowRows(window: DraftBasic['editWindow']): Row[] {
  const enabled = { label: fieldLabel('edit-window-enabled'), value: yesNo(window !== null) };
  if (window === null) return [enabled];
  return [
    enabled,
    { label: fieldLabel('edit-window-opensAt'), value: time(window.opensAt) },
    { label: fieldLabel('edit-window-closesAt'), value: time(window.closesAt) },
    { label: fieldLabel('edit-window-maxEdits'), value: count(window.maxEdits) },
  ];
}

export function ReadOnlyBasic({ basic }: { basic: DraftBasic }): ReactElement {
  const posts = basic.posts.flatMap((post, index): Row[] => {
    const label = (name: string): string => fieldLabel(`post-${String(index)}-${name}`);
    return [
      { label: label('code'), value: text(post.code) },
      { label: label('nameEn'), value: text(post.nameEn) },
      { label: label('nameBn'), value: text(post.nameBn) },
      { label: label('total'), value: count(post.total) },
    ];
  });
  const fees = basic.feeRows.flatMap((row, index): Row[] => {
    const label = (name: string): string => fieldLabel(`fee-${String(index)}-${name}`);
    return [
      { label: label('id'), value: text(row.id) },
      { label: label('applicationFee'), value: amount(row.applicationFee) },
      { label: label('processingCharge'), value: amount(row.processingCharge) },
    ];
  });
  return (
    <div className="draft-values">
      <ReviewList
        title={DRAFT_TEXT.namesHeading}
        rows={[
          { label: fieldLabel('names-nameEn'), value: text(basic.names.en) },
          { label: fieldLabel('names-nameBn'), value: text(basic.names.bn) },
          { label: fieldLabel('names-advertisementNo'), value: text(basic.advertisementNo) },
        ]}
        locked
      />
      <ReviewList
        title={DRAFT_TEXT.datesHeading}
        rows={[
          { label: fieldLabel('dates-opensAt'), value: time(basic.opensAt) },
          { label: fieldLabel('dates-closesAt'), value: time(basic.closesAt) },
          { label: fieldLabel('dates-ageReferenceDate'), value: date(basic.ageReferenceDate) },
        ]}
        locked
      />
      <ReviewList
        title={DRAFT_TEXT.editWindowHeading}
        rows={editWindowRows(basic.editWindow)}
        locked
      />
      {posts.length === 0 ? (
        <section aria-labelledby="posts-heading">
          <h2 id="posts-heading">{DRAFT_TEXT.postsHeading}</h2>
          <p>{DRAFT_TEXT.noPosts}</p>
        </section>
      ) : (
        <ReviewList title={DRAFT_TEXT.postsHeading} rows={posts} locked />
      )}
      <ReviewList
        title={DRAFT_TEXT.feesHeading}
        rows={[
          { label: fieldLabel('fees-enabled'), value: yesNo(basic.esahaj.enabled) },
          { label: fieldLabel('fees-chargePaise'), value: amount(basic.esahaj.chargePaise) },
          ...fees,
        ]}
        locked
      />
    </div>
  );
}
