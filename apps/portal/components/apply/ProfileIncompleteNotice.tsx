// The profile sections to complete and the link to the profile (R1-14): the start panel, the page
// of a draft whose profile misses a value (item gate) and a save refused with profile_incomplete.
import type { ProfileSection } from '@prb/eligibility';
import { Button, Notice, PORTAL_ROUTES, languageHref, t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';
import { sectionNames } from '../drives/DriveCard';

/** The profile sections to complete, and the link to the profile. */
export function ProfileIncompleteNotice({
  lang,
  missingSections,
  announce = false,
}: {
  lang: Lang;
  missingSections: readonly ProfileSection[];
  /** true: the notice appears after an action (a save) and is announced. */
  announce?: boolean;
}): ReactElement {
  return (
    <Notice tone="warning" announce={announce}>
      <p>
        {t(lang, 'drives.profileIncomplete', { sections: sectionNames(missingSections, lang) })}
      </p>
      <p>
        <Button variant="secondary" href={languageHref(PORTAL_ROUTES.profile, lang)}>
          {t(lang, 'drives.completeProfile')}
        </Button>
      </p>
    </Notice>
  );
}
