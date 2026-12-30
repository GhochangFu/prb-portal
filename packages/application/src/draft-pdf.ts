// R1-153: the content of a draft PDF and its digest. The API makes the record from the draft, the
// profile, the files and the place at the request of the draft PDF, and again at the submit. The
// same digest means that the candidate checked exactly the content that the submit stores. The
// digest covers more than the checklist digest: each answer, the profile values, the file
// checksums, the upload declarations, the place and the language. A digest is not logged.
import type { DraftDeclarations } from './declarations.js';
import type { ApplicationColumns } from './record.js';
import { sha256Hex } from './sha256.js';
import type { DraftProfile } from './view-types.js';

export interface DraftPdfSource {
  format: 1;
  configVersion: number;
  columns: ApplicationColumns;
  profile: DraftProfile;
  place: string;
  language: 'en' | 'bn';
  declarations: DraftDeclarations;
  paymentState: string;
  /** Each checked file of the draft: its slot and the checksum of its bytes. */
  files: { slot: string; sha256: string }[];
}

// The JSON text with sorted keys. `active` of a master row is no part of the form.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value)
      .filter(([key, item]) => key !== 'active' && item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

/** The SHA-256 hex of the canonical form of the content. */
export function draftPdfDigestOf(source: DraftPdfSource): string {
  const files = [...source.files].sort((a, b) => (a.slot < b.slot ? -1 : a.slot > b.slot ? 1 : 0));
  // `extraFields` can have a drive field with the ID `active`: its pairs go in as a list.
  const extraFields = Object.entries(source.columns.extraFields).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return sha256Hex(canonical({ ...source, files, columns: { ...source.columns, extraFields } }));
}
