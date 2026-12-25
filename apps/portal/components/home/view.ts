// The values of the home page that the server makes from the public drives (R1-97 Task A8). Pure.
import type { PublicDrive, PublicNotice } from '@prb/eligibility';
import { formatDate, type Lang, languageHref, PORTAL_ROUTES } from '@prb/ui';
import { advertHref } from '../../lib/drive-paths';
import { noticeText } from './texts';

/**
 * The search shows from this number of notices. It is here and not in NoticeSearch.tsx: a server
 * component gets no value from a client file, only components.
 */
export const MANY = 4;

/** 1 notice of the page. Each value is public: the search in the browser gets these rows. */
export interface NoticeRow {
  id: string;
  text: string;
  dateText: string;
  datetime: string;
  href: string;
}

/** The open drives with equal file rules are 1 set, in the order of the drives. */
export function readySetsOf(
  open: readonly PublicDrive[],
): { drives: PublicDrive[]; uploads: PublicDrive['uploads'] }[] {
  const sets = new Map<string, { drives: PublicDrive[]; uploads: PublicDrive['uploads'] }>();
  for (const drive of open) {
    const key = JSON.stringify(drive.uploads);
    const set = sets.get(key);
    if (set === undefined) sets.set(key, { drives: [drive], uploads: drive.uploads });
    else set.drives.push(drive);
  }
  return [...sets.values()];
}

/** The text of step 4. The page does not know the category: a fee of some categories is not sure. */
export function lastStepKeyOf(open: readonly PublicDrive[]) {
  if (!open.some(({ fee }) => fee !== null && fee.maxPaise > 0)) return 'home.steps.4.body';
  return open.every(({ fee }) => fee !== null && fee.minPaise > 0)
    ? 'home.steps.4.bodyFee'
    : 'home.steps.4.bodyFeeSome';
}

export function noticeRowsOf(lang: Lang, notices: readonly PublicNotice[]): NoticeRow[] {
  return notices.map((notice) => {
    const date = new Date(notice.atMs);
    return {
      id: notice.id,
      text: noticeText(lang, notice),
      dateText: formatDate(date, lang),
      datetime: date.toISOString(),
      // An edit starts on "My applications"; each other notice is about the advertisement.
      href:
        notice.type === 'edit'
          ? languageHref(PORTAL_ROUTES.applications, lang)
          : advertHref(notice.driveCode, lang),
    };
  });
}
