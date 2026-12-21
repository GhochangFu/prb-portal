// The seat matrix of a version (R1-11, design §8.5), read-only: no control changes it. The vertical
// seats, the horizontal seats and the seats by gender of each post with a "Total" row, then 1 table
// by category for each post (lead answer Q4). The sums of each post and the totals come from the
// admin group; the console adds only the sums of the "Total" row of the gender table (the posts
// with a split). Each number is in the Indian grouping (formatNumber). A post shows its English
// name and its Bengali name (lang="bn"). The codes of the posts and the kinds come from the file:
// a kind column has the key "kind:<code>", each row is made with Object.fromEntries, and a value is
// read only from an own key.
import { DataTable, formatNumber, type DataTableColumn } from '@prb/ui';
import type { ReactElement, ReactNode } from 'react';
import type {
  DriveNames,
  SeatCategory,
  SeatGenderSplit,
  SeatMatrixView,
  SeatPostView,
  SeatRecord,
} from '../../lib/admin-api.server';
import { DRIVE_TEXT } from '../../lib/messages';

const SPLIT_CATEGORIES: readonly SeatCategory[] = ['UR', 'SC', 'ST', 'OBC-A', 'OBC-B', 'EWS'];
const SINGLE_CATEGORIES: readonly SeatCategory[] = ['UR', 'SC', 'ST', 'OBC', 'EWS'];
const GENDERS = ['M', 'F', 'T'] as const;

type Row = Record<string, ReactNode>;

const POST_COLUMN: DataTableColumn = { key: 'post', label: DRIVE_TEXT.seatPostColumn };
const GENDER_COLUMNS: readonly DataTableColumn[] = [
  { key: 'gender:M', label: DRIVE_TEXT.seatMale, numeric: true },
  { key: 'gender:F', label: DRIVE_TEXT.seatFemale, numeric: true },
  { key: 'gender:T', label: DRIVE_TEXT.seatThirdGender, numeric: true },
];

// R1-89: a matrix has 1 OBC form. The own key OBC of the totals gives the single form.
function categoriesOf(view: SeatMatrixView): readonly SeatCategory[] {
  return Object.hasOwn(view.totals.vertical, 'OBC') ? SINGLE_CATEGORIES : SPLIT_CATEGORIES;
}

function verticalColumns(categories: readonly SeatCategory[]): DataTableColumn[] {
  return [
    POST_COLUMN,
    { key: 'total', label: DRIVE_TEXT.seatTotal, numeric: true },
    ...categories.map((category) => ({
      key: `vertical:${category}`,
      label: category,
      numeric: true,
    })),
  ];
}

// The English name and the Bengali name of a post (planner decision P11).
function postName(names: DriveNames): ReactNode {
  return (
    <>
      {`${names.en} (`}
      <span lang="bn">{names.bn}</span>
      {')'}
    </>
  );
}

// The number of the own key, or 0.
function countOf(counts: Record<string, number>, key: string): number {
  return Object.hasOwn(counts, key) ? (counts[key] ?? 0) : 0;
}

function kindColumns(view: SeatMatrixView): DataTableColumn[] {
  return view.horizontalKinds.map((kind) => ({
    key: `kind:${kind.code}`,
    label: kind.names.en,
    numeric: true,
  }));
}

// The cells of the kinds of a row.
function kindCells(view: SeatMatrixView, counts: Record<string, number>): [string, string][] {
  return view.horizontalKinds.map((kind) => [
    `kind:${kind.code}`,
    formatNumber(countOf(counts, kind.code)),
  ]);
}

// The cells of the genders of a row; "Not given" with no split.
function genderCells(split: SeatGenderSplit | null): [string, string][] {
  return GENDERS.map((key) => [
    `gender:${key}`,
    split === null ? DRIVE_TEXT.seatNotGiven : formatNumber(split[key]),
  ]);
}

function verticalRow(
  first: ReactNode,
  total: number,
  vertical: SeatRecord<number>,
  categories: readonly SeatCategory[],
): Row {
  return Object.fromEntries<ReactNode>([
    ['post', first],
    ['total', formatNumber(total)],
    ...categories.map((category): [string, string] => [
      `vertical:${category}`,
      formatNumber(Object.hasOwn(vertical, category) ? (vertical[category] ?? 0) : 0),
    ]),
  ]);
}

function horizontalRow(
  view: SeatMatrixView,
  first: ReactNode,
  counts: Record<string, number>,
): Row {
  return Object.fromEntries<ReactNode>([['post', first], ...kindCells(view, counts)]);
}

function genderRow(first: ReactNode, split: SeatGenderSplit): Row {
  return Object.fromEntries<ReactNode>([['post', first], ...genderCells(split)]);
}

// The table by category of 1 post: 1 row for each cell of the form, then the row "Total".
function PostTable({
  view,
  post,
  categories,
}: {
  view: SeatMatrixView;
  post: SeatPostView;
  categories: readonly SeatCategory[];
}): ReactElement {
  const columns: DataTableColumn[] = [
    { key: 'category', label: DRIVE_TEXT.seatCategoryColumn },
    { key: 'seats', label: DRIVE_TEXT.seatSeatsColumn, numeric: true },
    ...kindColumns(view),
    ...GENDER_COLUMNS,
  ];
  const row = (
    first: string,
    seats: number,
    horizontal: Record<string, number>,
    split: SeatGenderSplit | null,
  ): Row =>
    Object.fromEntries<ReactNode>([
      ['category', first],
      ['seats', formatNumber(seats)],
      ...kindCells(view, horizontal),
      ...genderCells(split),
    ]);
  const rows = [
    ...categories.flatMap((category) => {
      const cell = Object.hasOwn(post.cells, category) ? post.cells[category] : undefined;
      return cell === undefined ? [] : [row(category, cell.seats, cell.horizontal, cell.byGender)];
    }),
    row(DRIVE_TEXT.seatTotal, post.total, post.horizontal, post.byGender),
  ];
  return (
    <DataTable caption={DRIVE_TEXT.seatPostCaption(post.names.en)} columns={columns} rows={rows} />
  );
}

export function SeatMatrixTable({
  seatMatrix,
}: {
  seatMatrix: SeatMatrixView | null;
}): ReactElement {
  return (
    <section aria-labelledby="seat-matrix-heading">
      <h2 id="seat-matrix-heading">{DRIVE_TEXT.seatMatrixHeading}</h2>
      {seatMatrix === null ? <p>{DRIVE_TEXT.noSeatMatrix}</p> : <Matrix view={seatMatrix} />}
    </section>
  );
}

function Matrix({ view }: { view: SeatMatrixView }): ReactElement {
  const categories = categoriesOf(view);
  const verticalRows = [
    ...view.posts.map((post) =>
      verticalRow(postName(post.names), post.total, post.vertical, categories),
    ),
    verticalRow(DRIVE_TEXT.seatTotal, view.totals.total, view.totals.vertical, categories),
  ];
  const horizontalRows = [
    ...view.posts.map((post) => horizontalRow(view, postName(post.names), post.horizontal)),
    horizontalRow(view, DRIVE_TEXT.seatTotal, view.totals.horizontal),
  ];
  const split = view.posts.filter(
    (post): post is SeatPostView & { byGender: SeatGenderSplit } => post.byGender !== null,
  );
  const noSplit = view.posts.filter((post) => post.byGender === null);
  const genderTotal = { M: 0, F: 0, T: 0 };
  for (const post of split) {
    for (const key of GENDERS) genderTotal[key] += post.byGender[key];
  }
  const genderRows = [
    ...split.map((post) => genderRow(postName(post.names), post.byGender)),
    genderRow(DRIVE_TEXT.seatTotal, genderTotal),
  ];
  return (
    <>
      <DataTable
        caption={DRIVE_TEXT.seatVerticalCaption}
        columns={verticalColumns(categories)}
        rows={verticalRows}
      />
      {view.horizontalKinds.length === 0 ? null : (
        <DataTable
          caption={DRIVE_TEXT.seatHorizontalCaption}
          columns={[POST_COLUMN, ...kindColumns(view)]}
          rows={horizontalRows}
        />
      )}
      {split.length === 0 ? null : (
        <DataTable
          caption={DRIVE_TEXT.seatGenderCaption}
          columns={[POST_COLUMN, ...GENDER_COLUMNS]}
          rows={genderRows}
        />
      )}
      {noSplit.length === 0 ? null : (
        <p>{DRIVE_TEXT.noGenderSplit(noSplit.map((post) => post.names.en).join(', '))}</p>
      )}
      {view.posts.map((post, index) => (
        // The posts of 1 matrix have different codes; the position keeps the key safe.
        <PostTable key={index} view={view} post={post} categories={categories} />
      ))}
    </>
  );
}
