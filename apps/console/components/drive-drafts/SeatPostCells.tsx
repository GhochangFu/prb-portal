// The seats of the posts of a draft (R1-108, design §8.5): 1 table for each post with a row for each
// category. More than 5 posts are folded (owner answer Q8), each with its name and its total. The
// same tables have the inputs of the form or, for a reader, the values. A wide table scrolls in its
// own box.
import { ConsoleTable, type DataTableColumn, formatNumber, Icon, TextField } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import { DRAFT_TEXT } from '../../lib/draft-messages';
import type { DraftBasic } from '../../lib/draft-view';
import { DRIVE_TEXT } from '../../lib/messages';
import {
  cellFields,
  kindName,
  SEAT_GENDERS,
  type CellFields,
  type DraftSeatMatrix,
} from '../../lib/seat-form';

/** The most posts with open tables. */
const OPEN_POSTS = 5;
const GENDER_LABELS = {
  M: DRIVE_TEXT.seatMale,
  F: DRIVE_TEXT.seatFemale,
  T: DRIVE_TEXT.seatThirdGender,
};

type SeatPost = DraftSeatMatrix['posts'][number];
type SeatCell = SeatPost['cells'][number];
type ErrorOf = (field: string) => string | undefined;

/** The error of a section: a post, or the list of the kinds. */
export function SectionError({
  field,
  errorOf,
}: {
  field: string;
  errorOf: ErrorOf;
}): ReactElement | null {
  const error = errorOf(field);
  if (error === undefined) return null;
  return (
    <div className="draft-list-error">
      <p className="rb-error-msg" id={`${field}-error`}>
        <Icon name="alert" />
        {error}
      </p>
    </div>
  );
}

// 1 input. An empty field of a kind is 0 seats; the other fields need a number. The label has the category and the column: a person reads it with no table.
function SeatInput({
  field,
  label,
  seats,
  required,
  errorOf,
}: {
  field: string;
  label: string;
  seats: number | null;
  required: boolean;
  errorOf: ErrorOf;
}): ReactElement {
  return (
    <TextField
      id={field}
      name={field}
      label={label}
      error={errorOf(field)}
      required={required}
      width="xs"
      inputMode="numeric"
      autoComplete="off"
      defaultValue={seats === null ? '' : String(seats)}
    />
  );
}

// The columns of a table: the seats, each kind and the genders.
function columnsOf(matrix: DraftSeatMatrix, genders: boolean): DataTableColumn[] {
  const numeric = true;
  return [
    { key: 'category', label: DRIVE_TEXT.seatCategoryColumn },
    { key: 'seats', label: DRIVE_TEXT.seatSeatsColumn, numeric },
    ...matrix.kinds.map((kind, k) => ({
      key: `kind:${String(k)}`,
      label: kindName(kind, k),
      numeric,
    })),
    ...(genders
      ? SEAT_GENDERS.map((key) => ({ key: `gender:${key}`, label: GENDER_LABELS[key], numeric }))
      : []),
  ];
}

// The cells of a category. `show` gives the input or the value of a field.
function rowOf(
  cell: SeatCell,
  fields: CellFields,
  names: readonly string[],
  show: (field: string, label: string, seats: number | null) => ReactNode,
): Record<string, ReactNode> {
  const label = (text: string): string => DRAFT_TEXT.seatField(cell.category, text);
  return Object.fromEntries<ReactNode>([
    ['category', cell.category],
    ['seats', show(fields.seats.field, label(DRAFT_TEXT.seats), cell.seats)],
    ...fields.horizontal.map(({ field }, k): [string, ReactNode] => [
      `kind:${String(k)}`,
      show(field, label(DRAFT_TEXT.seatsOf(names[k] ?? '')), cell.horizontal[k]?.seats ?? null),
    ]),
    ...SEAT_GENDERS.map((key): [string, ReactNode] => [
      `gender:${key}`,
      show(
        fields.gender[key].field,
        label(DRAFT_TEXT.genderLabels[key]),
        cell.gender?.[key] ?? null,
      ),
    ]),
  ]);
}

const valueText = (_field: string, _label: string, seats: number | null): string =>
  seats === null ? DRIVE_TEXT.seatNotGiven : formatNumber(seats);

function Post({
  matrix,
  post,
  index,
  name,
  errorOf,
}: {
  matrix: DraftSeatMatrix;
  post: SeatPost;
  index: number;
  name: string;
  /** undefined: the values as text. */
  errorOf: ErrorOf | undefined;
}): ReactElement {
  const id = `seat-${String(index)}`;
  const kindNames = matrix.kinds.map(kindName);
  const show =
    errorOf === undefined
      ? valueText
      : (field: string, label: string, seats: number | null): ReactNode => (
          <SeatInput
            field={field}
            label={label}
            seats={seats}
            required={!/-h-[0-9]+$/.test(field)}
            errorOf={errorOf}
          />
        );
  const sum = post.cells.reduce((seats, cell) => seats + (cell.seats ?? 0), 0);
  return (
    <div className="draft-seat-post">
      {errorOf === undefined ? null : (
        <>
          <SectionError field={id} errorOf={errorOf} />
          <input type="hidden" name={`${id}-post`} value={post.post} />
          {post.cells.map((cell, c) => (
            <input
              key={cell.category}
              type="hidden"
              name={`${id}-${String(c)}-category`}
              value={cell.category}
            />
          ))}
          <label className="rb-choice">
            <input
              type="checkbox"
              className="draft-seat-split"
              name={`${id}-split`}
              value="on"
              defaultChecked={post.split}
            />
            <span>{DRAFT_TEXT.genderSplitLabel}</span>
          </label>
        </>
      )}
      {matrix.present ? <p>{DRAFT_TEXT.seatPostSum(formatNumber(sum))}</p> : null}
      <ConsoleTable
        cards={false}
        caption={DRIVE_TEXT.seatPostCaption(name)}
        columns={columnsOf(matrix, errorOf !== undefined || post.split)}
        rows={post.cells.map((cell, c) =>
          rowOf(cell, cellFields(post, index, c, cell.category, matrix.kinds), kindNames, show),
        )}
      />
    </div>
  );
}

/** 1 table for each post, with the inputs (errorOf) or the values. */
export function SeatPostCells({
  matrix,
  posts,
  errorOf,
  openFields = [],
}: {
  matrix: DraftSeatMatrix;
  /** The posts of the draft: their names and totals. */
  posts: DraftBasic['posts'];
  errorOf?: ErrorOf;
  /** The fields with an error of the check: their tables are open. */
  openFields?: readonly string[];
}): ReactElement {
  const folded = matrix.posts.length > OPEN_POSTS;
  return (
    <div className="draft-seat-posts">
      {matrix.posts.map((post, index) => {
        const known = posts.find(({ code }) => code === post.post);
        const name = known?.nameEn.trim() || post.post;
        const total = known?.total == null ? DRAFT_TEXT.notSet : formatNumber(known.total);
        const title = DRAFT_TEXT.seatPostTitle(name, post.post, total);
        const id = `seat-${String(index)}`;
        const table = (
          <Post matrix={matrix} post={post} index={index} name={name} errorOf={errorOf} />
        );
        // An error link and the keyboard go to the title of the post.
        return folded ? (
          <details
            key={index}
            className="draft-seat-fold"
            open={openFields.some((field) => field === id || field.startsWith(`${id}-`))}
          >
            <summary id={id}>{title}</summary>
            {table}
          </details>
        ) : (
          <section key={index} aria-labelledby={id}>
            <h3 id={id} tabIndex={-1}>
              {title}
            </h3>
            {table}
          </section>
        );
      })}
    </div>
  );
}
