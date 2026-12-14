// The heading of a group of fields in the step card (R1-58, revamp §6.2 item 4): a small capital
// h3 ("From your profile", "For this advertisement") and, for the profile group, the link "Edit
// profile" in the same row (not 1 hint under each field).
import type { ReactElement } from 'react';
import { type Lang, t } from '../text/i18n.js';

export interface GroupHeadingProps {
  lang: Lang;
  title: string;
  /** In the language of the page. */
  editHref?: string | undefined;
}

export function GroupHeading({ lang, title, editHref }: GroupHeadingProps): ReactElement {
  return (
    <div className="rb-grouphead">
      <h3>{title}</h3>
      {editHref === undefined ? null : (
        <a className="rb-grouphead-link" href={editHref}>
          {t(lang, 'apply.editProfile')}
        </a>
      )}
    </div>
  );
}
