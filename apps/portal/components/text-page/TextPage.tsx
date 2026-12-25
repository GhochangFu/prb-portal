// The help page, About us and the policies (server, R1-104): the title, the state of the text, the
// list of the sections and the sections. No client script and no call to the API.
import { type BoardSettings, type Lang, Notice, PageHeader, t } from '@prb/ui';
import type { ReactElement } from 'react';
import type { ShownText, TextName } from '../../lib/page-texts';
import type { TextSettings } from '../../lib/portal-env';
import { filledBlocks, filledSections, textValues } from '../../lib/text-values';
import { TextBlock } from './TextBlock';
import { TEXT_TITLES } from './titles';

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
}

export function TextPage({ name, lang, shown, settings, times }: TextPageProps): ReactElement {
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
