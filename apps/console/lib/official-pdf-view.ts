// The page of the official PDF of an advertisement (R1-131): the types of the answers, the texts, the
// notices of the address (a closed list) and the controls of a staff member. No 'server-only': the
// upload form uses the texts and the check of the file in the browser.
import type { MeView, PersonView } from './admin-api.server';
import { errorOf, reasonError } from './drive-view';
import { allowsInDrive } from './navigation';
import { queryValue } from './search-params';

/** 1 PDF of GET /admin/v1/drives/:driveCode/official-pdf. */
export interface PdfItem {
  uploadId: string;
  sizeBytes: number;
  uploadedBy: PersonView;
  uploadedAt: string;
  approvedBy: PersonView | null;
  approvedAt: string | null;
}

export interface OfficialPdfView {
  driveCode: string;
  maxBytes: number;
  waiting: PdfItem | null;
  public: PdfItem | null;
  removed:
    (PdfItem & { removedBy: PersonView | null; removedAt: string | null; reason: string }) | null;
}

export type PdfAction = 'approve' | 'remove';
export const PDF_ACTIONS: readonly PdfAction[] = ['approve', 'remove'];

/** The form of an upload ID (@prb/files). */
export const UPLOAD_ID = /^[a-z2-7]{26}$/;

export const PDF_TEXT = {
  title: 'Official PDF',
  link: 'Official PDF of the advertisement',
  meta: (code: string) => `Drive ${code}`,
  lead: 'The PDF "Information to applicants" of this drive. The public page of the advertisement links to it. A super admin uploads the PDF, and another super admin approves it.',
  back: 'Back to the drive',
  publicHeading: 'Public PDF',
  publicNone: 'No PDF is public. The page of the advertisement shows no link.',
  publicNote:
    'Applicants can download this PDF when the drive has a published version. A change can take some minutes to show.',
  waitingHeading: 'PDF that waits for approval',
  waitingNote:
    'Open the PDF and check that it is the correct document. When you approve it, it becomes public and replaces the public PDF.',
  ownUpload: 'You uploaded this PDF. Another super admin must approve it.',
  readOnly: 'A super admin must approve this PDF.',
  removedHeading: 'Last removed PDF',
  size: 'Size',
  uploaded: 'Uploaded by',
  approved: 'Approved by',
  removedBy: 'Removed by',
  reason: 'Reason',
  open: 'Download the PDF',
  approve: 'Approve and make public',
  removeWaiting: 'Refuse this PDF',
  removePublic: 'Remove the public PDF',
  removeReason: 'Reason for the refusal',
  removePublicReason: 'Reason for the removal',
  uploadHeading: 'Upload a PDF',
  uploadReplace: 'The new PDF replaces the public PDF only after the approval.',
  fileLabel: 'PDF file',
  fileHint: (max: string) => `PDF only, ${max} or smaller.`,
  upload: 'Upload',
  noScript: 'The upload needs JavaScript. Use a browser with JavaScript to upload a PDF.',
  checking: 'The file is being prepared.',
  uploading: 'The file is being uploaded. Do not close this page.',
  confirming: 'The file is being checked.',
  signIn: 'Sign in again',
  fileUnavailable: 'The PDF cannot be opened now. Try again later.',
  fileNotFound: 'The PDF is not there',
} as const;

const NOTICES = {
  uploaded: 'The PDF is uploaded. Another super admin must approve it.',
  approved: 'The PDF is approved. The page of the advertisement links to it in some minutes.',
  removed: 'The PDF is removed.',
  changed: 'Another person changed this PDF. Look at the page again. Nothing has changed.',
  own_upload: 'You uploaded this PDF. Another super admin must approve it.',
  reason_required: 'Enter a reason',
  reason_too_long: 'The reason can have 1000 characters or fewer',
} as const;

export type PdfNotice = keyof typeof NOTICES;
type ReasonError = 'reason_required' | 'reason_too_long';

const DONE: readonly PdfNotice[] = ['uploaded', 'approved', 'removed'];

/** The message of the address: a notice of the list, and the PDF of a reason that is not valid. */
export function readPdfNotice(
  params: Record<string, string | string[] | undefined>,
):
  | { kind: 'status'; text: string; tone: 'success' | 'warning' }
  | { kind: 'reason'; error: ReasonError; uploadId: string }
  | undefined {
  const value = queryValue(params, 'notice');
  const notice = (Object.keys(NOTICES) as PdfNotice[]).find((known) => known === value);
  if (notice === undefined) return undefined;
  if (notice === 'reason_required' || notice === 'reason_too_long') {
    const uploadId = queryValue(params, 'upload') ?? '';
    return UPLOAD_ID.test(uploadId) ? { kind: 'reason', error: notice, uploadId } : undefined;
  }
  const tone = DONE.includes(notice) ? 'success' : 'warning';
  return { kind: 'status', text: NOTICES[notice], tone };
}

export function officialPdfPath(code: string): string {
  return `/drives/${code}/official-pdf`;
}

/** The page with a notice. A reason that is not valid also names its PDF. */
export function pdfNoticePath(code: string, notice: PdfNotice, uploadId?: string): string {
  const upload = uploadId === undefined ? '' : `&upload=${uploadId}`;
  return `${officialPdfPath(code)}?notice=${notice}${upload}`;
}

/** The notice of a removal with no good reason, or null. */
export function removeReasonError(reason: string): ReasonError | null {
  return reasonError(reason);
}

/** The notice of an error answer of an action, or null for a plain page. */
export function pdfNoticeOf(body: unknown): PdfNotice | null {
  switch (errorOf(body)?.error) {
    case 'official_pdf_changed':
    case 'upload_not_found':
      return 'changed';
    case 'approver_is_uploader':
      return 'own_upload';
    case 'reason_required':
      return 'reason_required';
    case 'reason_too_long':
      return 'reason_too_long';
    default:
      return null;
  }
}

/** true when the staff member can upload, approve and remove. The admin group checks each call. */
export function canChangePdf(me: MeView | undefined, driveCode: string): boolean {
  return me !== undefined && allowsInDrive(me, 'config.publish', driveCode);
}

/** The message for a file that cannot be a PDF of this size, or null. The API checks the file too. */
export function fileProblem(file: { name: string; size: number; type: string }, maxBytes: number) {
  if (file.type !== 'application/pdf' && !(file.type === '' && /\.pdf$/i.test(file.name))) {
    return UPLOAD_ERRORS.type;
  }
  if (file.size === 0) return UPLOAD_ERRORS.empty;
  return file.size > maxBytes ? UPLOAD_ERRORS.large : null;
}

const UPLOAD_ERRORS = {
  none: 'Select a PDF file',
  type: 'This file is not a PDF. Select a PDF file.',
  empty: 'This file is empty. Select another file.',
  large: 'This file is too large. Make a smaller PDF and try again.',
  unreadable:
    'This PDF cannot be opened. It can be damaged or have a password. Save it again and upload the new file.',
  failed: 'The upload stopped. Check your internet connection and try again.',
  waiting: 'A PDF already waits for approval. Load this page again to see it.',
  limit: 'You made too many uploads. Try again in 1 hour.',
  session: 'Your session ended. Sign in again, then upload the PDF.',
  access: 'You cannot upload a PDF for this drive.',
  other: 'The PDF cannot be uploaded now. Try again later.',
} as const;

export const NO_FILE = UPLOAD_ERRORS.none;
export const UPLOAD_FAILED = UPLOAD_ERRORS.failed;
export const SESSION_ENDED = UPLOAD_ERRORS.session;

/** The code of file_invalid (the check of the stored file). */
function fileCodeText(code: string | undefined): string {
  switch (code) {
    case 'type_not_allowed':
    case 'wrong_type':
      return UPLOAD_ERRORS.type;
    case 'too_small':
      return UPLOAD_ERRORS.empty;
    case 'too_large':
      return UPLOAD_ERRORS.large;
    case 'unreadable':
      return UPLOAD_ERRORS.unreadable;
    default:
      return UPLOAD_ERRORS.failed;
  }
}

/** The message for an error answer of the link route or of the confirm route. */
export function uploadErrorText(answer: {
  http: number;
  code: string | undefined;
  fileCode?: string | undefined;
}): string {
  if (answer.http === 401) return UPLOAD_ERRORS.session;
  if (answer.http === 403) return UPLOAD_ERRORS.access;
  switch (answer.code) {
    case 'file_invalid':
      return fileCodeText(answer.fileCode);
    case 'official_pdf_waiting':
      return UPLOAD_ERRORS.waiting;
    case 'too_many_uploads':
      return UPLOAD_ERRORS.limit;
    case 'upload_expired':
      return UPLOAD_ERRORS.failed;
    default:
      return UPLOAD_ERRORS.other;
  }
}
