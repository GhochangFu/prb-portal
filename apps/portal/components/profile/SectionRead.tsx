// 1 section of the read view of p08 as a compact card of layout A (R1-78, revamp §6.5): the head
// with the title, the saved text after a save and the Edit link of the section (planner decision
// P15 of R1-12: ?edit=<section>, with #<section> so that the form opens at its place), the values
// as label-above-value pairs, and an optional foot. The contact section has no Edit link (R1-06
// owns the data; question Q9): its foot has the 2 change links.
import { Button, t, type Lang } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';

export type EditableSection = 'personal' | 'address' | 'education' | 'languages';

export interface SectionReadProps {
  lang: Lang;
  id: EditableSection | 'contact';
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  edit?: EditableSection;
  /** R1-152: the link "Change" of the preview, to the section on the profile page. */
  changeHref?: string;
  /** The saved text of this section (?saved=): 1 p.rb-profile-saved[role="status"] in the head. */
  status?: ReactNode;
  /** The actions under the rows (the contact section: the 2 change links). */
  foot?: ReactNode;
}

const EDIT_KEYS = {
  personal: 'profile.edit.personal',
  address: 'profile.edit.address',
  education: 'profile.edit.education',
  languages: 'profile.edit.languages',
} as const;

export function SectionRead({
  lang,
  id,
  title,
  rows,
  edit,
  changeHref,
  status,
  foot,
}: SectionReadProps): ReactElement {
  const titleId = `${id}-title`;
  return (
    <section id={id} className="rb-profile-sec rb-compact" aria-labelledby={titleId}>
      <div className="rb-profile-sec-head">
        <h2 id={titleId}>{title}</h2>
        {status === undefined ? null : (
          <p className="rb-profile-saved" role="status">
            {status}
          </p>
        )}
        {edit === undefined ? null : (
          <Button variant="secondary" size="sm" icon="pen" href={`?edit=${edit}#${edit}`}>
            {/* The screen reader reads the full name of the action, for example "Edit address". */}
            <span aria-hidden="true">{t(lang, 'profile.edit')}</span>
            <span className="rb-sr">{t(lang, EDIT_KEYS[edit])}</span>
          </Button>
        )}
        {changeHref === undefined ? null : (
          <Button variant="secondary" size="sm" icon="pen" href={changeHref}>
            {t(lang, 'review.change')}
            <span className="rb-sr"> {title}</span>
          </Button>
        )}
      </div>
      <dl className="rb-profile-values">
        {rows.map((row) => (
          <div key={row.label} className="rb-review-row">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      {foot === undefined ? null : <div className="rb-profile-sec-foot">{foot}</div>}
    </section>
  );
}
