// The compare view of 2 versions of a drive (R1-29, design §8.3 "compare 2 versions"): the form,
// then the 5 sections of the readable changes, each with a table or "No change". The same version
// 2 times gives the form with the error (status 200) and no call of the compare. A missing or bad
// value of `from` or `to`, or a version that the drive does not have, gives the form with no table.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import {
  ChangeTable,
  SECTION_TITLES,
  type SectionKey,
} from '../../../../components/drives/ChangeTable';
import { CompareForm, SAME_VERSION } from '../../../../components/drives/CompareForm';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  getCompare,
  getVersions,
  type CompareView,
} from '../../../../lib/admin-api.server';
import { loadedValue, pageCall } from '../../../../lib/drive-page.server';

type SearchParams = Record<string, string | string[] | undefined>;

const TITLE = 'Compare 2 versions';
const SECTIONS: readonly SectionKey[] = ['dates', 'eligibility', 'form', 'fees', 'other'];

// A version number of the query: 1 value with the form of a version number.
function versionOf(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && VERSION_NUMBER.test(value) ? value : undefined;
}

export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const query = await searchParams;
  const from = versionOf(query.from);
  const same = from !== undefined && from === versionOf(query.to);
  return { title: `${same ? 'Error: ' : ''}${TITLE} – WBPRB Admin Console` };
}

function Sections({ compare }: { compare: CompareView }): ReactElement {
  return (
    <>
      {SECTIONS.map((key) => {
        const changes = compare.sections[key];
        const id = `section-${key}`;
        return (
          <section key={key} aria-labelledby={id}>
            <h2 id={id}>{SECTION_TITLES[key]}</h2>
            {changes.length === 0 ? (
              <p>No change</p>
            ) : (
              <ChangeTable section={key} changes={changes} from={compare.from} to={compare.to} />
            )}
          </section>
        );
      })}
    </>
  );
}

export default async function ComparePage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<ReactElement> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  const query = await searchParams;
  const from = versionOf(query.from);
  const to = versionOf(query.to);
  const path = `/drives/${code}/compare${from !== undefined && to !== undefined ? `?from=${from}&to=${to}` : ''}`;
  const call = await pageCall(path);
  const list = loadedValue(await getVersions(call.token, call.forward, code), path);
  const numbers = list.versions.map((entry) => entry.version);
  const known = (value: string | undefined): value is string =>
    value !== undefined && numbers.includes(Number(value));
  const same = from !== undefined && from === to;

  let compare: CompareView | undefined;
  if (!same && known(from) && known(to)) {
    compare = loadedValue(await getCompare(call.token, call.forward, code, from, to), path);
  }
  const name = list.names?.en ?? code;
  return (
    <>
      <PageHeader
        title={
          compare === undefined
            ? TITLE
            : `Changes from version ${from ?? ''} to version ${to ?? ''}`
        }
        meta={name}
      />
      <p>
        <a href={`/drives/${code}`}>All versions of this drive</a>
      </p>
      <CompareForm
        code={code}
        versions={numbers}
        from={known(from) ? Number(from) : undefined}
        to={known(to) ? Number(to) : undefined}
        error={same ? SAME_VERSION : undefined}
      />
      {compare === undefined ? null : (
        <>
          {compare.identical ? <p>The 2 versions have the same content.</p> : null}
          <Sections compare={compare} />
        </>
      )}
    </>
  );
}
