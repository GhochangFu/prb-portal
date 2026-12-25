'use client';
// The form of the seat matrix of a draft (R1-108), in the pattern of DraftForm: 1 plain POST with
// the whole matrix, so that it works with no JavaScript. With JavaScript the form first checks the
// values that the console cannot send, with the functions of the act route: the ErrorSummary takes
// the focus and the typed values stay. The errors of the check are at their fields until then. The
// link of an error opens the folded table of its field.
import { Button, ErrorSummary } from '@prb/ui';
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type SyntheticEvent,
} from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftBasic, DraftNoticeCode } from '../../lib/draft-view';
import {
  seatFormErrors,
  seatFormOf,
  type DraftSeatMatrix,
  type SeatError,
} from '../../lib/seat-form';
import { useSubmitOnce } from '../drives/SubmitOnceButton';
import { DraftNotice } from './DraftNotice';
import { SeatKindRows } from './SeatKindRows';
import { SeatPostCells } from './SeatPostCells';

const SAVED: DraftNoticeCode = 'seat-matrix-saved';

function openTable(field: string): void {
  document.getElementById(field)?.closest('details')?.setAttribute('open', '');
}

// Before the ErrorSummary moves the focus: a field in a folded table cannot take it.
function openTarget(event: MouseEvent<HTMLElement>): void {
  const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
  if (link !== null) openTable(link.getAttribute('href')?.slice(1) ?? '');
}

export function SeatMatrixForm({
  url,
  token,
  revision,
  matrix,
  posts,
  rows,
  errors: checkErrors,
  notice,
}: {
  /** The act route of the draft. */
  url: string;
  token: string;
  revision: number;
  matrix: DraftSeatMatrix;
  posts: DraftBasic['posts'];
  /** The number of rows of the kinds. */
  rows: number;
  /** The errors of the check. */
  errors: readonly SeatError[];
  notice: DraftNoticeCode | undefined;
}): ReactElement {
  const once = useSubmitOnce();
  const [shown, setShown] = useState<{ attempt: number; errors: readonly SeatError[] }>({
    attempt: 0,
    errors: checkErrors,
  });
  const typed = shown.attempt > 0;

  useEffect(() => {
    if (!typed || document.title.startsWith(DRAFT_TEXT.errorPrefix)) return;
    document.title = `${DRAFT_TEXT.errorPrefix}${document.title}`;
  }, [typed]);

  // After a save with errors, the ErrorSummary takes the focus from the notice. The notice gets it
  // back: a person must hear first that the seats are saved. The list of the errors comes next.
  const savedBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    savedBox.current?.querySelector<HTMLElement>('[role="status"]')?.focus();
  }, [notice]);

  const texts = new Map<string, string>();
  for (const { field, text } of shown.errors) {
    const other = texts.get(field);
    texts.set(field, other === undefined ? text : `${other} ${text}`);
  }
  const errorOf = (field: string): string | undefined => texts.get(field);

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>): void => {
    const data = new FormData(event.currentTarget);
    const { submitter } = event.nativeEvent as SubmitEvent;
    if (submitter instanceof HTMLButtonElement) data.append(submitter.name, submitter.value);
    const form = seatFormOf(data);
    const found = form === undefined ? [] : seatFormErrors(form);
    if (found.length > 0) {
      event.preventDefault();
      for (const { field } of found) openTable(field);
      setShown(({ attempt }) => ({ attempt: attempt + 1, errors: found }));
      return;
    }
    once.guard(event);
  };

  return (
    <section className="rb-panel draft-part draft-seats" aria-labelledby="seat-matrix">
      <div className="rb-panel-head">
        <h2 id="seat-matrix" tabIndex={-1}>
          {DRAFT_TEXT.seatMatrix}
        </h2>
        <p>{DRAFT_TEXT.seatMatrixHelp}</p>
        {matrix.present ? null : <p>{DRAFT_TEXT.seatMatrixNew}</p>}
      </div>
      <div className="rb-panel-body">
        {notice === SAVED && !typed ? (
          <div ref={savedBox}>
            <DraftNotice notice={notice} />
          </div>
        ) : null}
        <form method="post" action={url} noValidate onSubmit={onSubmit}>
          <div onClickCapture={openTarget}>
            <ErrorSummary
              key={shown.attempt}
              errors={shown.errors.map(({ field, label, text }) => ({
                field,
                message: DRAFT_TEXT.errorAt(label, text),
              }))}
            />
          </div>
          <input type="hidden" name="action" value="seat-matrix" />
          <input type="hidden" name="token" value={token} />
          <input type="hidden" name="revision" value={String(revision)} />
          <SeatKindRows matrix={matrix} rows={rows} errorOf={errorOf} submitted={once.submitted} />
          <h3 className="draft-seat-heading">{DRAFT_TEXT.seatPostsHeading}</h3>
          <input type="hidden" name="posts" value={String(matrix.posts.length)} />
          <SeatPostCells
            matrix={matrix}
            posts={posts}
            errorOf={errorOf}
            openFields={checkErrors.map(({ field }) => field)}
          />
          <div className="rb-actions">
            <Button
              type="submit"
              variant="primary"
              name="step"
              value="save"
              inactive={once.submitted}
            >
              {DRAFT_TEXT.saveSeatMatrix}
            </Button>
          </div>
        </form>
      </div>
    </section>
  );
}
