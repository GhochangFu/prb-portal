// The notices of the home page, newest first. The server makes all rows. From 4
// notices the list has a search.
import { type Lang, t } from '@prb/ui';
import type { ReactElement } from 'react';
import { NoticeList } from './NoticeList';
import { NoticeSearch } from './NoticeSearch';
import { MANY, type NoticeRow } from './view';

/** `rows` is null when the drives are not available. */
export function Notices({ lang, rows }: { lang: Lang; rows: NoticeRow[] | null }): ReactElement {
  return (
    <section className="rb-home-sec" aria-labelledby="home-notices">
      <h2 id="home-notices">{t(lang, 'home.notices.heading')}</h2>
      <div className="rb-home-notices">
        {rows === null || rows.length === 0 ? (
          <p className="rb-home-empty">
            {t(lang, rows === null ? 'home.notices.unavailable' : 'home.notices.none')}
          </p>
        ) : rows.length >= MANY ? (
          <NoticeSearch lang={lang} rows={rows} />
        ) : (
          <NoticeList rows={rows} />
        )}
      </div>
    </section>
  );
}
