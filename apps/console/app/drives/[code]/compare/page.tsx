// The compare view of 2 versions of a drive (R1-29, design §8.3 "compare 2 versions"): the form,
// then the 5 sections of the readable changes, each with a table or "No change". The same version
// 2 times gives the form with the error (status 200) and no call of the compare. A missing or bad
// value of `from` or `to`, or a version that the drive does not have, gives the form with no table.
import { DetailCard, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { ChangeTable, type SectionKey } from '../../../../components/drives/ChangeTable';
import { CompareForm } from '../../../../components/drives/CompareForm';
import {
  DRIVE_CODE,
  VERSION_NUMBER,
  getCompare,
  type CompareView,
} from '../../../../lib/admin-api.server';
import { loadedValue, metadataNotFound, readVersions } from '../../../../lib/drive-page.server';
import { DRIVE_TEXT, DRIVE_WORDS, TEXT } from '../../../../lib/messages';

type SearchParams = Record<string, string | string[] | undefined>;

const SECTIONS: readonly SectionKey[] = ['dates', 'eligibility', 'form', 'fees', 'other'];

// A version number of the query: 1 value with the form of a version number.
function versionOf(value: string | string[] | undefined): string | undefined {
  return typeof value === 'string' && VERSION_NUMBER.test(value) ? value : undefined;
}

// The path of the page for the sign-in after an ended session (the versions of the query only when
// both have the form of a version number).
function pathOf(code: string, from: string | undefined, to: string | undefined): string {
  return `/drives/${code}/compare${from !== undefined && to !== undefined ? `?from=${from}&to=${to}` : ''}`;
}

// A drive that is not found has the title of not-found.tsx: the metadata calls notFound(). The
// metadata and the page use the same answer (readVersions).
export async function generateMetadata({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<SearchParams>;
}): Promise<Metadata> {
  const { code } = await params;
  if (!DRIVE_CODE.test(code)) notFound();
  const query = await searchParams;
  const from = versionOf(query.from);
  const to = versionOf(query.to);
  metadataNotFound((await readVersions(pathOf(code, from, to), code)).loaded);
  const same = from !== undefined && from === to;
  return { title: `${same ? DRIVE_TEXT.errorPrefix : ''}${DRIVE_TEXT.compareTitle}` };
}

function Sections({ compare }: { compare: CompareView }): ReactElement {
  return (
    <>
      {SECTIONS.map((key) => {
        const changes = compare.sections[key];
        const id = `section-${key}`;
        return (
          <DetailCard key={key} headingId={id} title={DRIVE_WORDS.section[key]}>
            {changes.length === 0 ? (
              <p>{TEXT.noChange}</p>
            ) : (
              <ChangeTable section={key} changes={changes} from={compare.from} to={compare.to} />
            )}
          </DetailCard>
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
  const path = pathOf(code, from, to);
  const { call, loaded } = await readVersions(path, code);
  const list = loadedValue(loaded, path);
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
      <PageStrip
        title={
          compare === undefined
            ? DRIVE_TEXT.compareHeading
            : DRIVE_TEXT.changesHeading(from ?? '', to ?? '')
        }
        meta={name}
      />
      <p>
        <a href={`/drives/${code}`}>{DRIVE_TEXT.allVersions}</a>
      </p>
      <DetailCard>
        <CompareForm
          code={code}
          versions={numbers}
          from={known(from) ? Number(from) : undefined}
          to={known(to) ? Number(to) : undefined}
          error={same ? DRIVE_TEXT.sameVersion : undefined}
        />
      </DetailCard>
      {compare === undefined ? null : (
        <>
          {compare.identical ? <p>{DRIVE_TEXT.sameContent}</p> : null}
          <Sections compare={compare} />
        </>
      )}
    </>
  );
}
