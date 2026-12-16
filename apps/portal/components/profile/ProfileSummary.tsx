// The summary card of p08: the initials, the name, the registration number, the 2 verified
// contacts, and the count of complete sections with a progress bar. The count leaves out a section
// that misses a value of the final submit (R1-61 P19); the text "You can apply" keeps the start
// rule (each of the 5 sections in completeSections).
import { Icon, Identifier, formatNumber, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { initialsOf } from './format';

export const SECTION_COUNT = 5;

export interface ProfileSummaryProps {
  lang: Lang;
  name: string;
  registrationNumber: string;
  completeCount: number;
  /** Each of the 5 sections is complete for the start of an application. */
  canApply: boolean;
}

export function ProfileSummary({
  lang,
  name,
  registrationNumber,
  completeCount,
  canApply,
}: ProfileSummaryProps): ReactElement {
  const complete = t(lang, 'profile.sectionsComplete', { n: formatNumber(completeCount, lang) });
  // The registration number stays in Latin characters (an identifier, ux §8).
  const [beforeNo, afterNo = ''] = t(lang, 'profile.registrationNo').split('{no}');
  return (
    <div className="rb-panel rb-profile-card">
      <span className="rb-avatar" aria-hidden="true">
        {initialsOf(name)}
      </span>
      <div className="rb-profile-id">
        <p className="rb-profile-name">{name}</p>
        <p className="rb-small">
          {beforeNo}
          <Identifier>{registrationNumber}</Identifier>
          {afterNo}
        </p>
        <p className="rb-verified">
          <span>
            <Icon name="check" />
            {t(lang, 'profile.mobileVerified')}
          </span>
          <span>
            <Icon name="check" />
            {t(lang, 'profile.emailVerified')}
          </span>
        </p>
      </div>
      <div className="rb-profile-meter">
        <p>
          <strong>{complete}</strong>
          {canApply ? <span className="rb-small">{t(lang, 'profile.canApply')}</span> : null}
        </p>
        <progress max={SECTION_COUNT} value={completeCount} aria-label={complete}>
          {complete}
        </progress>
      </div>
    </div>
  );
}
