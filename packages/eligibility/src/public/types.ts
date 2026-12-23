// The public facts of a drive (R1-97 D-1): the answer of GET /candidate/v1/public/drives. Each key
// is public. A new key here is a new public fact: TC-R1-97-05 has the fixed list.
import type { DocumentUploadRule, ImageUploadRule } from '@prb/drives';

export type PublicWindow = 'open' | 'upcoming' | 'closed';

/** The dates of the edit window: as in the file (+05:30), and as UTC instants. */
export interface PublicEditDates {
  opensAt: string;
  closesAt: string;
  opensAtInstant: string;
  closesAtInstant: string;
}

/** The online fee of the fee rows in paise. No category is evaluated. */
export interface PublicFee {
  minPaise: number;
  maxPaise: number;
}

/** The public facts with no value that depends on the time. */
export interface PublicDriveFacts {
  driveCode: string;
  names: { en: string; bn: string };
  advertisementNo: string;
  /** As in the file, +05:30. */
  opensAt: string;
  closesAt: string;
  /** UTC. */
  opensAtInstant: string;
  closesAtInstant: string;
  /** null: no fee row has the channel `online`. */
  fee: PublicFee | null;
  /** null: the file has no edit window, or no field that an edit can change. */
  editWindow: PublicEditDates | null;
  uploads: {
    photo: ImageUploadRule;
    signature: ImageUploadRule;
    /** The different rules of the documents of the drive. Empty: it asks for no document. */
    documents: DocumentUploadRule[];
  };
  /** UTC: the live date of the published version when it replaced an earlier one, else null. */
  newVersionAt: string | null;
}

/** 1 drive of the answer: the facts and the state at the time of the answer. */
export interface PublicDrive extends PublicDriveFacts {
  window: PublicWindow;
  /** null: no edit window, or it is closed. */
  editWindow: (PublicEditDates & { state: 'not_open' | 'open' }) | null;
}

export interface PublicDrivesResponse {
  /** The service clock, UTC. */
  now: string;
  drives: PublicDrive[];
}

export type TimeLeft =
  { unit: 'days' | 'hours' | 'minutes'; count: number } | { unit: 'under_minute' };

export type NoticeType = 'open' | 'near' | 'edit' | 'version';

/** 1 notice of the home page. The portal makes the date text and the link. */
export interface PublicNotice {
  id: string;
  type: NoticeType;
  driveCode: string;
  names: { en: string; bn: string };
  /** The date of the notice in epoch milliseconds. */
  atMs: number;
  /** The last date of the applications, as in the file. */
  closesAt: string;
}
