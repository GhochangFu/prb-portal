// The notices of rule D5 on the profile page (R1-61 P7): 1 warning for each section that is
// complete for the start of an application but misses a value that the final submit needs. Each
// notice has a link to the edit form of its section.
import { Notice, t, type Lang, type MessageKey } from '@prb/ui';
import type { ReactElement } from 'react';

type PendingSection = 'personal' | 'education';

const TEXT_KEYS: Readonly<Record<PendingSection, MessageKey>> = {
  personal: 'profile.pending.personal',
  education: 'profile.pending.education',
};

const SECTION_KEYS: Readonly<Record<PendingSection, MessageKey>> = {
  personal: 'profile.section.personal',
  education: 'profile.section.education',
};

function isPending(section: string): section is PendingSection {
  return section === 'personal' || section === 'education';
}

// The name of the section inside a sentence: English starts it with a small letter.
function sectionName(lang: Lang, section: PendingSection): string {
  const title = t(lang, SECTION_KEYS[section]);
  return lang === 'en' ? title.charAt(0).toLowerCase() + title.slice(1) : title;
}

export function PendingNotices(props: {
  pendingSections: readonly string[];
  lang: Lang;
}): ReactElement | null {
  const { lang } = props;
  const sections = props.pendingSections.filter(isPending);
  if (sections.length === 0) return null;
  return (
    <>
      {sections.map((section) => (
        <Notice key={section} tone="warning">
          <p>{t(lang, TEXT_KEYS[section])}</p>
          <p>
            <a className="rb-profile-notice-link" href={`?edit=${section}#${section}`}>
              {t(lang, 'profile.pending.link', { section: sectionName(lang, section) })}
            </a>
          </p>
        </Notice>
      ))}
    </>
  );
}
