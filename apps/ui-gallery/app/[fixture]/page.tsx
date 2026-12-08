import { fixtures } from '@prb/ui/fixtures';
import { notFound } from 'next/navigation';

export default async function FixturePage({ params, searchParams }: PageProps<'/[fixture]'>) {
  const { fixture } = await params;
  const entry = Object.hasOwn(fixtures, fixture) ? fixtures[fixture] : undefined;
  if (entry === undefined) notFound();

  const query: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(await searchParams)) {
    query[key] = Array.isArray(value) ? value[0] : value;
  }
  const content = entry.render({ lang: query.lang === 'bn' ? 'bn' : 'en', params: query });
  if (entry.fullPage === true) return content;
  return (
    <div className="rb-root">
      <main id="main" className="rb-page">
        <h1>{fixture}</h1>
        {content}
      </main>
    </div>
  );
}
