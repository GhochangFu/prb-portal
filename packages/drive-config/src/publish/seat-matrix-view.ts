// The seat matrix of a configuration version for the admin API and the console (R1-11, design
// §8.5, lead answer Q4): the totals of the runner (1 source: seatMatrixTotals of @prb/drives), the
// names of each post and its cells (R1-89: 5 or 6, the cells of the OBC form of the matrix). Each
// object is new, so the frozen facts do not change.
import { seatMatrixTotals } from '@prb/drives';
import type {
  DriveFacts,
  GenderSplit,
  SeatCellFacts,
  SeatMatrixPostReport,
  SeatMatrixReport,
  VerticalRecord,
} from '@prb/drives';
import type { LabelText } from './labels.js';

export interface SeatMatrixCellView {
  seats: number;
  horizontal: Record<string, number>;
  byGender: GenderSplit | null;
}

/** The report entry of a post, with its names and its cells (R1-89: 5 or 6; lead answer Q4). */
export interface SeatMatrixPostView extends SeatMatrixPostReport {
  names: LabelText;
  cells: VerticalRecord<SeatMatrixCellView>;
}

export interface SeatMatrixView {
  horizontalKinds: { code: string; names: LabelText }[];
  posts: SeatMatrixPostView[];
  totals: SeatMatrixReport['totals'];
}

function copyNames(names: LabelText): LabelText {
  return { en: names.en, bn: names.bn };
}

/** A new cell. The keys of `horizontal` come from the file: Object.fromEntries makes own keys. */
function copyCell(cell: SeatCellFacts): SeatMatrixCellView {
  return {
    seats: cell.seats,
    horizontal: Object.fromEntries(Object.entries(cell.horizontal)),
    byGender:
      cell.byGender === null
        ? null
        : { M: cell.byGender.M, F: cell.byGender.F, T: cell.byGender.T },
  };
}

/** The seat matrix of a loaded configuration as new objects, or `null` when it has none. */
export function seatMatrixView(config: { facts: DriveFacts }): SeatMatrixView | null {
  const { posts, seatMatrix } = config.facts;
  if (posts === null || seatMatrix === null) {
    return null;
  }
  const report = seatMatrixTotals(posts, seatMatrix);
  const names = new Map(posts.map((post) => [post.code, post.names]));
  const entries = new Map(seatMatrix.posts.map((entry) => [entry.post, entry]));
  return {
    horizontalKinds: seatMatrix.horizontalKinds.map((kind) => ({
      code: kind.code,
      names: copyNames(kind.names),
    })),
    posts: report.posts.map((entry) => {
      const post = names.get(entry.post);
      const matrix = entries.get(entry.post);
      if (post === undefined || matrix === undefined) {
        // seatMatrixTotals gives an entry only for a root post with a matrix entry.
        throw new Error('seat matrix view: no post');
      }
      return {
        ...entry,
        names: copyNames(post),
        cells: Object.fromEntries(
          seatMatrix.categories.flatMap((category) => {
            // The loader gives each cell of `categories`.
            const cell = Object.hasOwn(matrix.vertical, category)
              ? matrix.vertical[category]
              : undefined;
            return cell === undefined ? [] : [[category, copyCell(cell)] as const];
          }),
        ) as VerticalRecord<SeatMatrixCellView>,
      };
    }),
    totals: report.totals,
  };
}
