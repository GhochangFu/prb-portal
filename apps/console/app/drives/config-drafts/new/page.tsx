// The page that starts a configuration draft from a recorded version (R1-108): only for a super
// admin (the admin group checks the role again). A version with no test candidates cannot be copied:
// then there is no form. After a refusal the query has a code of a closed list, never the typed
// drive code.
import { Notice, PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { forbidden, notFound } from 'next/navigation';
import type { ReactElement } from 'react';
import { StartForm } from '../../../../components/drive-drafts/StartForm';
import { DRIVE_CODE, VERSION_NUMBER, type VersionView } from '../../../../lib/admin-api.server';
import { DRAFT_TEXT } from '../../../../lib/draft-messages';
import { canWriteDrafts, readDraftStartError, startHref } from '../../../../lib/draft-view';
import {
  loadedValue,
  metadataNotFound,
  pageCall,
  readVersion,
} from '../../../../lib/drive-page.server';
import { draftTokenOf } from '../../../../lib/form-token.server';
import { queryValue, type SearchParams } from '../../../../lib/search-params';

const PATH = '/drives/config-drafts/new';

type Query = Awaited<SearchParams>;

// The source version of the query, or notFound() for a value of a bad form: no call.
function sourceOf(query: Query): { drive: string; version: string; path: string } {
  const drive = queryValue(query, 'drive') ?? '';
  const version = queryValue(query, 'version') ?? '';
  if (!DRIVE_CODE.test(drive) || !VERSION_NUMBER.test(version)) notFound();
  return { drive, version, path: startHref(drive, version) };
}

const canCopy = (view: VersionView): boolean => view.testCandidates.status !== 'missing';

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  const title = DRAFT_TEXT.pageTitle(DRAFT_TEXT.startHeading);
  const query = await searchParams;
  if (!canWriteDrafts((await pageCall(PATH)).me)) return { title };
  const { drive, version, path } = sourceOf(query);
  const { loaded } = await readVersion(path, drive, version);
  metadataNotFound(loaded);
  // "Error: " only when the page shows the form with the error.
  const error =
    readDraftStartError(query) !== undefined && loaded.status === 'ok' && canCopy(loaded.value);
  return { title: `${error ? DRAFT_TEXT.errorPrefix : ''}${title}` };
}

export default async function DraftStartPage({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<ReactElement> {
  const query = await searchParams;
  if (!canWriteDrafts((await pageCall(PATH)).me)) forbidden();
  const { drive, version, path } = sourceOf(query);
  const { call, loaded } = await readVersion(path, drive, version);
  const view = loadedValue(loaded, path);
  const error = readDraftStartError(query);
  return (
    <>
      <PageHeader
        title={DRAFT_TEXT.startHeading}
        lead={DRAFT_TEXT.startLead(DRAFT_TEXT.sourceOf(drive, view.version))}
      />
      <p>
        <a href={`/drives/${drive}/versions/${version}`}>{DRAFT_TEXT.backToVersion}</a>
      </p>
      {canCopy(view) ? (
        <StartForm
          token={draftTokenOf(call.token, null, 'start')}
          drive={drive}
          version={version}
          error={error === undefined ? undefined : DRAFT_TEXT.startErrors[error]}
        />
      ) : (
        <Notice tone="warning">{DRAFT_TEXT.noTestCandidates}</Notice>
      )}
    </>
  );
}
