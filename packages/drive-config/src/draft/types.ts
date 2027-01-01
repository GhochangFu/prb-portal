// The types of a drive draft (R1-108): the changes of the basic data, the views of the draft tree
// and the result of the check. This package has no type of `apps/api`.
import type { SeatMatrixView } from '../publish/seat-matrix-view.js';

export type { DraftState, RequestState, ResultCode } from '../tables.js';

/** A change of 1 part of the basic data. The values are stored as typed; the check judges them. */
export type BasicChange =
  | { part: 'names'; nameEn: string; nameBn: string; advertisementNo: string }
  | { part: 'dates'; opensAt: string; closesAt: string; ageReferenceDate: string }
  | {
      part: 'editWindow';
      editWindow: { opensAt: string; closesAt: string; maxEdits: number | null } | null;
    }
  | {
      part: 'posts';
      posts: {
        /** The index of the row in the stored list `posts`; `null`: a new row. */
        from: number | null;
        code: string;
        nameEn: string;
        nameBn: string;
        total: number | null;
      }[];
    }
  | {
      part: 'fees';
      esahaj: { enabled: boolean; chargePaise: number };
      rows: { id: string; applicationFee: number; processingCharge: number }[];
    };

/** The basic data of a draft. A value of a wrong type in the tree is '' or `null`. */
export interface DraftBasic {
  names: { en: string; bn: string };
  advertisementNo: string;
  opensAt: string;
  closesAt: string;
  ageReferenceDate: string;
  editWindow: {
    opensAt: string;
    closesAt: string;
    maxEdits: number | null;
    fieldCount: number;
  } | null;
  /** In the order of the tree: the index is the `from` of a posts change. */
  posts: { code: string; nameEn: string; nameBn: string; total: number | null }[];
  /** The `post` text of each entry of `seatMatrix.posts`, in the file order ('' for a value that
   *  is not a text). null: the tree has no list `seatMatrix.posts`. */
  seatMatrixPosts: string[] | null;
  esahaj: { enabled: boolean; chargePaise: number | null };
  feeRows: {
    id: string;
    applicationFee: number | null;
    processingCharge: number | null;
    hasRule: boolean;
  }[];
}

/** The parts of a draft that the editor only shows. */
export interface DraftOtherParts {
  ageBands: {
    id: string;
    minYears: number | null;
    maxYears: number | null;
    hasCondition: boolean;
  }[];
  eligibilityRules: { id: string; hasCondition: boolean }[];
  sections: { id: string; title: { en: string; bn: string } }[];
  fields: {
    id: string;
    section: string;
    type: string;
    required: boolean;
    label: { en: string; bn: string };
    /** The date cannot be after the day of the save (R1-153). */
    notFuture?: true;
  }[];
  documents: {
    id: string;
    label: { en: string; bn: string };
    caption?: { en: string; bn: string };
    /** The text that only some candidates see (R1-169). */
    note?: { en: string; bn: string };
    /** The IDs of the fields of the certificate (R1-153). */
    details?: string[];
  }[];
  declarations: { id: string; en: string; bn: string }[];
  /** null: no matrix, or the configuration does not load. */
  seatMatrix: SeatMatrixView | null;
  seatMatrixState: 'none' | 'shown' | 'hidden_by_errors';
}

/** The result of the check: the loader and the runner of `record`, and the rule R8. */
export interface DraftCheckResult {
  status: 'passed' | 'failed' | 'invalid_config' | 'invalid_file';
  /** `null`: the loader refuses the configuration. */
  contentHash: string | null;
  errors: {
    source: 'config' | 'candidates' | 'openPoints';
    path: string;
    code: string;
    params: Record<string, string | number>;
  }[];
  candidates: { total: number; passed: number; failed: number; gaps: number };
}

export type DraftWarningCode = 'closes_in_past' | 'edit_window_no_fields' | 'source_years';
