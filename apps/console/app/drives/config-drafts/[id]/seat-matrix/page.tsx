// The seat matrix of a configuration draft (R1-108, design §8.5). A super admin types the kinds and
// the seats of an open draft; each other reader sees the values as text. The page shows the matrix
// as it is stored, also when the check refuses it. The admin group checks the role again and writes
// the audit event of the read. With check=1 the page also runs the check of the present state and
// shows the errors of the matrix at their fields. `rows` is only a number of empty rows.
import { Button, ConsoleTable, Notice, PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import '../../../../../components/drive-drafts/drive-drafts.css';
import { DraftNotice } from '../../../../../components/drive-drafts/DraftNotice';
import { rowLabel } from '../../../../../components/drive-drafts/rowLabel';
import { SeatMatrixForm } from '../../../../../components/drive-drafts/SeatMatrixForm';
import { SeatPostCells } from '../../../../../components/drive-drafts/SeatPostCells';
import { LangText } from '../../../../../components/drives/VersionTable';
import { DRAFT_TEXT } from '../../../../../lib/draft-messages';
import {
  draftIdOfPath,
  readDraft,
  readDraftCheck,
  readDraftMatrix,
} from '../../../../../lib/draft-page.server';
import { canWriteDrafts, readDraftNotice, type DraftView } from '../../../../../lib/draft-view';
import { loadedValue, metadataNotFound } from '../../../../../lib/drive-page.server';
import { draftTokenOf } from '../../../../../lib/form-token.server';
import type { SearchParams } from '../../../../../lib/search-params';
import {
  readKindRows,
  seatErrorsOf,
  type DraftMatrixView,
  type DraftSeatMatrix,
  type SeatError,
} from '../../../../../lib/seat-form';

type Params = Promise<{ id: string }>;
type Query = Awaited<SearchParams>;
interface Props {
  params: Params;
  searchParams: SearchParams;
}

type ShownCheck =
  | { kind: 'none' | 'unavailable' | 'changed' }
  /** otherErrors: the draft has an error that is not of the matrix. */
  | { kind: 'result'; errors: SeatError[]; otherErrors: boolean };

const pathOf = (id: string): string => `/drives/config-drafts/${id}/seat-matrix`;

// The matrix has 1 table for each post: the admin group refuses a save with no post, and with an
// empty or a double code.
function canHaveForm({ posts, categories }: DraftSeatMatrix): boolean {
  const codes = posts.map(({ post }) => post);
  return (
    posts.length > 0 &&
    categories.length > 0 &&
    new Set(codes).size === codes.length &&
    codes.every((code) => code.trim() !== '')
  );
}

// The check of the state that the page shows. A check with no answer does not hide the matrix.
async function shownCheck(
  path: string,
  draft: DraftView,
  view: DraftMatrixView,
  query: Query,
): Promise<ShownCheck> {
  if (query.check !== '1') return { kind: 'none' };
  const { loaded } = await readDraftCheck(path, draft.id);
  if (loaded.status === 'unavailable') return { kind: 'unavailable' };
  const check = loadedValue(loaded, path);
  if (check.revision !== view.revision || draft.revision !== view.revision) {
    return { kind: 'changed' };
  }
  const own = check.errors.filter(
    ({ source, path: place }) => source === 'config' && /^seatMatrix(?:\.|$)/.test(place),
  );
  return {
    kind: 'result',
    errors: seatErrorsOf(own, view.matrix, draft.basic.seatMatrixPosts),
    otherErrors: own.length < check.errors.length,
  };
}

// What the page shows, for the title and for the page. The reads run 1 time for each request.
async function readPage({ params, searchParams }: Props) {
  const id = draftIdOfPath((await params).id);
  const path = pathOf(id);
  const [read, matrixRead] = await Promise.all([readDraft(path, id), readDraftMatrix(path, id)]);
  const draft = loadedValue(read.loaded, path);
  const view = loadedValue(matrixRead.loaded, path);
  const query = await searchParams;
  const open = canWriteDrafts(read.call.me) && view.state === 'open';
  const editable = open && canHaveForm(view.matrix);
  const shown: ShownCheck = editable
    ? await shownCheck(path, draft, view, query)
    : { kind: 'none' };
  return { id, path, call: read.call, draft, view, query, open, editable, shown };
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const id = draftIdOfPath((await props.params).id);
  const path = pathOf(id);
  const title = DRAFT_TEXT.pageTitle(DRAFT_TEXT.seatMatrix);
  const reads = await Promise.all([readDraft(path, id), readDraftMatrix(path, id)]);
  for (const { loaded } of reads) metadataNotFound(loaded);
  // The page itself answers a read with no value.
  if (reads.some(({ loaded }) => loaded.status !== 'ok')) return { title };
  const { shown } = await readPage(props);
  const prefix = shown.kind === 'result' && shown.errors.length > 0 ? DRAFT_TEXT.errorPrefix : '';
  return { title: `${prefix}${title}` };
}

function CheckNotes({ shown }: { shown: ShownCheck }): ReactElement | null {
  switch (shown.kind) {
    case 'none':
      return null;
    case 'unavailable':
      return <Notice tone="warning">{DRAFT_TEXT.checkUnavailable}</Notice>;
    case 'changed':
      return <Notice tone="warning">{DRAFT_TEXT.checkChanged}</Notice>;
    case 'result':
      return (
        <>
          {shown.errors.length === 0 ? (
            <Notice tone="success">{DRAFT_TEXT.seatNoErrors}</Notice>
          ) : null}
          {shown.otherErrors ? <Notice tone="warning">{DRAFT_TEXT.seatOtherErrors}</Notice> : null}
        </>
      );
  }
}

// The kinds and the seats as text.
function MatrixText({
  matrix,
  posts,
}: {
  matrix: DraftSeatMatrix;
  posts: DraftView['basic']['posts'];
}): ReactElement {
  if (!matrix.present) return <p>{DRAFT_TEXT.noSeatMatrix}</p>;
  return (
    <div className="draft-seats">
      {matrix.kinds.length === 0 ? (
        <p>{DRAFT_TEXT.noKinds}</p>
      ) : (
        <ConsoleTable
          caption={DRAFT_TEXT.kindsHeading}
          columns={[
            { key: 'code', label: rowLabel(DRAFT_TEXT.kindLabels.code) },
            { key: 'nameEn', label: rowLabel(DRAFT_TEXT.kindLabels.nameEn) },
            { key: 'nameBn', label: rowLabel(DRAFT_TEXT.kindLabels.nameBn) },
          ]}
          rows={matrix.kinds.map((kind) => ({
            code: kind.code,
            nameEn: <LangText text={kind.nameEn} />,
            nameBn: <LangText text={kind.nameBn} />,
          }))}
        />
      )}
      <SeatPostCells matrix={matrix} posts={posts} />
    </div>
  );
}

export default async function SeatMatrixPage(props: Props): Promise<ReactElement> {
  const { id, path, call, draft, view, query, open, editable, shown } = await readPage(props);
  const notice = readDraftNotice(query);
  const { matrix } = view;
  return (
    <>
      <PageStrip title={DRAFT_TEXT.seatMatrix} meta={DRAFT_TEXT.draftHeading(draft.driveCode)} />
      {notice === undefined || editable ? null : <DraftNotice notice={notice} />}
      <p>
        <a href={`/drives/config-drafts/${id}`}>{DRAFT_TEXT.backToDraftPage}</a>
      </p>
      {open && !editable ? <Notice tone="warning">{DRAFT_TEXT.seatPostsFirst}</Notice> : null}
      {editable ? (
        <>
          <div className="draft-seat-check">
            <CheckNotes shown={shown} />
            <p>
              <Button variant="secondary" href={`${path}?check=1`}>
                {shown.kind === 'none' ? DRAFT_TEXT.checkLink : DRAFT_TEXT.checkAgain}
              </Button>
            </p>
          </div>
          <SeatMatrixForm
            url={`/drives/config-drafts/${id}/act`}
            token={draftTokenOf(call.token, id, 'seat-matrix')}
            revision={view.revision}
            matrix={matrix}
            posts={draft.basic.posts}
            rows={readKindRows(query)}
            errors={shown.kind === 'result' ? shown.errors : []}
            notice={notice}
          />
        </>
      ) : (
        <MatrixText matrix={matrix} posts={draft.basic.posts} />
      )}
    </>
  );
}
