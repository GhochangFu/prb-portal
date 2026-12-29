// The help page, About us and the policies (server, R1-104): the title, the state of the text, the
// list of the sections and the sections. No client script. The part
// "How to apply" of the help page has the links to the guides of the drives (R1-150).
import { type BoardSettings, type Lang, Notice, PageHeader, t } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ShownText, TextName } from '../../lib/page-texts';
import type { TextSettings } from '../../lib/portal-env';
import { filledBlocks, filledSections, textValues } from '../../lib/text-values';
import { TextBlock } from './TextBlock';
import { TEXT_TITLES } from './titles';

/** The section of the help page that the menu item "How to apply" opens (PORTAL_ROUTES.how). */
const HOW_ID = 'how';

/** A guide "How to apply" of a drive. */
export interface GuideItem {
  href: string;
  /** The name of the drive in the language of the page. */
  name: string;
}

/** A text with this number of sections or more has a list of them. */
const LONG_PAGE = 4;
const LIST_ID = 'on-this-page';

export interface TextPageProps {
  name: TextName;
  /** The language of the page. */
  lang: Lang;
  shown: ShownText;
  settings: BoardSettings;
  /** The times and the limits of the texts. */
  times: TextSettings;
  /** The guides of the drives; only the help page has them. Empty: no list. */
  guides?: readonly GuideItem[];
}

function GuideList({ lang, guides }: { lang: Lang; guides: readonly GuideItem[] }): ReactElement {
  return (
    <div className="rb-text-guides" lang={lang}>
      <h3>{t(lang, 'guide.link')}</h3>
      <ul className="rb-text-labels">
        {guides.map(({ href, name }) => (
          <li key={href}>
            <a href={href}>{t(lang, 'guide.for', { name })}</a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TextPage({
  name,
  lang,
  shown,
  settings,
  times,
  guides = [],
}: TextPageProps): ReactElement {
  const values = textValues(settings, times, shown.lang);
  const intro = filledBlocks(shown.text.intro, values);
  const sections = filledSections(shown.text.sections, values);
  // The language of the text, when it is not the language of the page (WCAG 3.1.2).
  const textLang = shown.lang === lang ? undefined : shown.lang;
  const long = sections.length >= LONG_PAGE;
  return (
    <>
      <PageHeader title={t(lang, TEXT_TITLES[name])} />
      {shown.draft ? (
        <Notice tone="warning" title={t(lang, 'text.draftTitle')}>
          {t(lang, 'text.draftBody')}
        </Notice>
      ) : null}
      {shown.englishOnly ? <Notice tone="info">{t(lang, 'text.onlyEnglish')}</Notice> : null}
      <div className={long ? 'rb-text rb-text-long' : 'rb-text'}>
        {long ? (
          <nav className="rb-text-nav" aria-labelledby={LIST_ID}>
            <p id={LIST_ID}>{t(lang, 'text.sections')}</p>
            <ul lang={textLang}>
              {sections.map((section) => (
                <li key={section.id}>
                  <a href={`#${section.id}`}>{section.heading}</a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <div className="rb-text-body" lang={textLang}>
          {intro.map((block, index) => (
            <TextBlock key={index} block={block} values={values} />
          ))}
          {sections.map((section) => (
            <section key={section.id} aria-labelledby={section.id}>
              <h2 id={section.id}>{section.heading}</h2>
              {section.id === HOW_ID && guides.length > 0 ? (
                <GuideList lang={lang} guides={guides} />
              ) : null}
              {section.blocks.map((block, index) => (
                <TextBlock key={index} block={block} values={values} />
              ))}
            </section>
          ))}
        </div>
      </div>
    </>
  );
}
