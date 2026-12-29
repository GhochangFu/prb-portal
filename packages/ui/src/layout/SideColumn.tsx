// The side column of layout A (R1-58, revamp §6.2 item 4): the card "Eligibility check" as a
// compact table (rule | result badge) and the card "Help" (information to applicants, how to apply,
// FAQ, raise a query). The table has 2 columns, so it stays a table at each width (TC-R1-38-63).
import { type ReactElement, useId } from 'react';
import type { EligibilityRow } from '../content/EligibilityList.js';
import { Icon } from '../primitives/Icon.js';
import { type Lang, type MessageKey, t } from '../text/i18n.js';

export interface HelpLinks {
  information: string;
  howToApply: string;
  /** The guide of the drive (R1-150): a new tab keeps the typed values of the form. */
  howToApplyNewTab?: boolean;
  faq: string;
  query: string;
}

function ResultBadge({ lang, result }: { lang: Lang; result: EligibilityRow['result'] }) {
  if (result === 'meets') {
    return (
      <span className="rb-badge rb-badge-success">
        <Icon name="check" />
        {t(lang, 'eligible.meets')}
      </span>
    );
  }
  if (result === 'fails') {
    return (
      <span className="rb-badge rb-badge-danger">
        <Icon name="alert" />
        {t(lang, 'eligible.fails')}
      </span>
    );
  }
  return (
    <span className="rb-badge rb-badge-info">
      <Icon name="info" />
      {t(lang, 'eligible.unknown')}
    </span>
  );
}

/** The table of the Eligibility check card: Rule | Result badge. No rows: nothing renders. */
export function EligibilityTable({
  lang,
  rows,
}: {
  lang: Lang;
  rows: readonly EligibilityRow[];
}): ReactElement | null {
  if (rows.length === 0) return null;
  return (
    <table className="rb-sidetable">
      <thead>
        <tr>
          <th scope="col">{t(lang, 'side.rule')}</th>
          <th scope="col">{t(lang, 'side.result')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={row.id ?? `row-${String(index)}`}>
            <th scope="row">
              {row.rule}
              <span className="rb-sidetable-value">{row.value}</span>
            </th>
            <td>
              <ResultBadge lang={lang} result={row.result} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** No rows: nothing renders. */
export function EligibilityCard({
  lang,
  rows,
}: {
  lang: Lang;
  rows: readonly EligibilityRow[];
}): ReactElement | null {
  const id = useId();
  if (rows.length === 0) return null;
  return (
    <section className="rb-sidecard" aria-labelledby={id}>
      <h2 id={id}>{t(lang, 'apply.eligibility.title')}</h2>
      <EligibilityTable lang={lang} rows={rows} />
    </section>
  );
}

export function HelpCard({ lang, links }: { lang: Lang; links: HelpLinks }): ReactElement {
  const id = useId();
  const items: readonly { key: MessageKey; href: string; newTab?: boolean | undefined }[] = [
    { key: 'side.information', href: links.information },
    { key: 'nav.how', href: links.howToApply, newTab: links.howToApplyNewTab },
    { key: 'side.faq', href: links.faq },
    { key: 'footer.linkQuery', href: links.query },
  ];
  return (
    <section className="rb-sidecard" aria-labelledby={id}>
      <h2 id={id}>{t(lang, 'side.help')}</h2>
      <ul className="rb-sidelinks">
        {items.map((item) => (
          <li key={item.key}>
            {item.newTab === true ? (
              <a href={item.href} target="_blank" rel="noopener">
                {t(lang, item.key)}
                <span className="rb-sr">{` (${t(lang, 'side.newTab')})`}</span>
              </a>
            ) : (
              <a href={item.href}>{t(lang, item.key)}</a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface SideColumnProps {
  lang: Lang;
  eligibility: readonly EligibilityRow[];
  help: HelpLinks;
}

export function SideColumn({ lang, eligibility, help }: SideColumnProps): ReactElement {
  return (
    <div className="rb-sidecol rb-compact">
      <EligibilityCard lang={lang} rows={eligibility} />
      <HelpCard lang={lang} links={help} />
    </div>
  );
}
