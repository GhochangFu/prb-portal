// The public facts of a drive (R1-97 D-1): the answer of GET /candidate/v1/public/drives. Each key
// is public. A new key here is a new public fact: TC-R1-97-05 has the fixed list.
import type { DocumentUploadRule, ImageUploadRule } from '@prb/drives';
import type { LocalText } from '@prb/rules';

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

export type NoticeType = 'open' | 'near' | 'edit';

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

/** 1 age limit. `who`: the group in words; null: each candidate that no earlier row fits. */
export interface PublicAgeRow {
  who: LocalText | null;
  minYears: number;
  maxYears: number;
  /** The whole years of service that the group needs. null: no such rule. */
  minServiceYears: number | null;
  /** The lowest age after the years of service are taken off. null: no such rule. */
  minAgeAfterService: number | null;
  /** R1-146: the rule and an example, when the highest age depends on the years of service. */
  note?: LocalText | undefined;
}

/** 1 fee row. `paise`: the total to pay online; null: this group cannot pay online. */
export interface PublicFeeRow {
  who: LocalText | null;
  paise: number | null;
}

/** 1 list of who can apply: for example the genders or the categories. */
export interface PublicChoice {
  label: LocalText;
  options: LocalText[];
}

/** 1 document to upload. `when` null: each candidate uploads it. */
export interface PublicDocument {
  label: LocalText;
  when: LocalText | null;
  /** R1-153: the text below the name. A document without it has no key. */
  caption?: LocalText | undefined;
  /** R1-169: the text for some candidates, after its condition. A document without it has no key. */
  note?: LocalText | undefined;
  file: DocumentUploadRule;
}

/** R1-131: the official PDF of the advertisement. `publishedAt`: when it became public, UTC. */
export interface PublicOfficialPdf {
  sizeBytes: number;
  publishedAt: string;
}

/**
 * R1-103: the public facts of 1 advertisement with no value that depends on the time. The first row
 * of `ages` and of `fees` that fits a candidate applies. One exception (rule O4, `evaluateAge`): after
 * a row of `ages` with a service rule, a later row with none applies inside its age limits.
 */
export interface PublicAdvertisementFacts extends PublicDriveFacts {
  /** YYYY-MM-DD: the date for the age. null: the drive has no age limit. */
  ageOn: string | null;
  ages: PublicAgeRow[];
  fees: PublicFeeRow[];
  choices: PublicChoice[];
  rules: LocalText[];
  /** true: a rule is not here, or a group has only a general text. */
  moreRules: boolean;
  documents: PublicDocument[];
  posts: { names: LocalText; total: number }[];
  /** R1-131: null when the drive has no public PDF. */
  officialPdf: PublicOfficialPdf | null;
  /**
   * R1-144: the version of the drive file that is published now. The guide "How to apply" compares
   * its own version with it. null: an API before R1-144 does not give the number.
   */
  configVersion: number | null;
}

/** The advertisement at a time. A closed drive and a closed edit window stay. */
export interface PublicAdvertisement extends PublicAdvertisementFacts {
  window: PublicWindow;
  editWindow: (PublicEditDates & { state: 'not_open' | 'open' | 'closed' }) | null;
}

/** The answer of GET /candidate/v1/public/advertisements. */
export interface PublicAdvertisementsResponse {
  /** The service clock, UTC. */
  now: string;
  /** Each published drive, also when it is closed. */
  advertisements: PublicAdvertisementFacts[];
}
