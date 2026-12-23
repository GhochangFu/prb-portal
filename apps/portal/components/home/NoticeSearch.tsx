'use client';
// The search in the notices (R1-97 D-5): the only client script of the home page. The server markup
// has all the notices and the empty live region. The box shows after the hydration, because it
// cannot work before. The search is in the browser only: no request and no change of the URL. The
// rows have only public values.
import { formatNumber, hasText, Icon, type Lang, t } from '@prb/ui';
import { type ReactElement, useEffect, useRef, useState } from 'react';
import { useHydrated } from '../../lib/use-hydrated';
import { NoticeList } from './NoticeList';
import type { NoticeRow } from './view';

export { MANY } from './view';

/** The live region gets its text this time after the last key. */
const SETTLE_MS = 400;

/** The text of the row has the query. The query is plain text, not a pattern. */
export function matches(row: NoticeRow, query: string): boolean {
  return hasText(row.text, query);
}

function resultText(lang: Lang, rows: readonly NoticeRow[], query: string): string {
  if (query.trim() === '') return '';
  const count = rows.filter((row) => matches(row, query)).length;
  if (count === 0) return t(lang, 'home.search.none', { query: query.trim() });
  if (count === 1) return t(lang, 'home.search.count1');
  return t(lang, 'home.search.count', { n: formatNumber(count, lang) });
}

export function NoticeSearch({ lang, rows }: { lang: Lang; rows: NoticeRow[] }): ReactElement {
  const hydrated = useHydrated();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setStatus(resultText(lang, rows, query));
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [lang, rows, query]);

  function clear(): void {
    setQuery('');
    setStatus('');
    box.current?.focus();
  }

  return (
    <>
      <div className="rb-home-search" hidden={!hydrated}>
        {hydrated ? (
          <>
            <label className="rb-label" htmlFor="home-search">
              {t(lang, 'home.search.label')}
            </label>
            <div className="rb-home-search-row">
              <div className="rb-ctl rb-ctl-lead">
                <span className="rb-ctl-icon">
                  <Icon name="search" />
                </span>
                <input
                  className="rb-input"
                  id="home-search"
                  type="text"
                  autoComplete="off"
                  ref={box}
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') clear();
                  }}
                />
              </div>
              {query === '' ? null : (
                <button
                  type="button"
                  className="rb-btn rb-btn-secondary rb-home-clear"
                  onClick={clear}
                >
                  {t(lang, 'home.search.clear')}
                </button>
              )}
            </div>
          </>
        ) : null}
        <p role="status">{status}</p>
      </div>
      <NoticeList rows={rows} shows={(row) => matches(row, query)} />
    </>
  );
}
