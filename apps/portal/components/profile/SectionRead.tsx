// 1 section of the read view of p08: the rows as a ReviewList, and the Edit link of the section
// (planner decision P15: ?edit=<section>, with #<section> so that the form opens at its place). The contact section has no Edit link (R1-06 owns the
// data; question Q9).
import { Button, ReviewList, t, type Lang } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';

export type EditableSection = 'personal' | 'address' | 'education' | 'languages';

export interface SectionReadProps {
  lang: Lang;
  id: EditableSection | 'contact';
  title: string;
  rows: readonly { label: string; value: ReactNode }[];
  edit?: EditableSection;
}

const EDIT_KEYS = {
  personal: 'profile.edit.personal',
  address: 'profile.edit.address',
  education: 'profile.edit.education',
  languages: 'profile.edit.languages',
} as const;

export function SectionRead({ lang, id, title, rows, edit }: SectionReadProps): ReactElement {
  return (
    <div id={id}>
      <ReviewList title={title} rows={rows} lang={lang} />
      {edit === undefined ? null : (
        <p>
          <Button variant="secondary" size="sm" icon="pen" href={`?edit=${edit}#${edit}`}>
            {/* The screen reader reads the full name of the action, for example "Edit address". */}
            <span aria-hidden="true">{t(lang, 'profile.edit')}</span>
            <span className="rb-sr">{t(lang, EDIT_KEYS[edit])}</span>
          </Button>
        </p>
      )}
    </div>
  );
}
