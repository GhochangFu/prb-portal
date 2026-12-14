import { fixtures } from '@prb/ui/fixtures';
import { notFound } from 'next/navigation';

/** The fixtures that render their own h1: the gallery adds no second h1 to them. */
const OWN_HEADING = new Set(['page-header', 'acknowledgement-slip', 'form-step-frame']);

/**
 * The cards and the empty state have an h3: on a page they are in a section with an h2. The
 * gallery gives them that h2, so that the heading levels have no gap (axe `heading-order`).
 */
const SECTION_HEADING: Readonly<Record<string, string>> = {
  'application-card': 'Your applications',
  'vacancy-card': 'Open advertisements',
  'empty-state': 'Admit cards',
};

export default async function FixturePage({ params, searchParams }: PageProps<'/[fixture]'>) {
  const { fixture } = await params;
  const entry = Object.hasOwn(fixtures, fixture) ? fixtures[fixture] : undefined;
  if (entry === undefined) notFound();

  const query: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(await searchParams)) {
    query[key] = Array.isArray(value) ? value[0] : value;
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined) search.set(key, value);
  }
  const text = search.toString();
  const path = text === '' ? `/${fixture}` : `/${fixture}?${text}`;
  const content = entry.render({ lang: query.lang === 'bn' ? 'bn' : 'en', params: query, path });
  if (entry.fullPage === true) return content;
  return (
    <div className={entry.portal === true ? 'rb-root rb-portal' : 'rb-root'}>
      <main id="main" className="rb-page">
        {OWN_HEADING.has(fixture) ? null : <h1>{fixture}</h1>}
        {Object.hasOwn(SECTION_HEADING, fixture) ? <h2>{SECTION_HEADING[fixture]}</h2> : null}
        {content}
      </main>
    </div>
  );
}
