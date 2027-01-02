// The texts of the upload error codes (R1-15). The API and the browser checks give the codes; the
// portal makes the texts from upload.error.* of @prb/ui in the language of the page.
import type { SlotLimits } from '@prb/application/form';
import { formatNumber, t, toBengaliDigits, type Lang, type MessageKey } from '@prb/ui';

/** Codes that have 1 text with no parameter. */
const PLAIN_KEYS: Readonly<Record<string, MessageKey>> = {
  type_not_allowed: 'upload.error.type_not_allowed',
  size_mismatch: 'upload.error.size_mismatch',
  checksum_mismatch: 'upload.error.checksum_mismatch',
  unreadable: 'upload.error.unreadable',
  password_protected: 'upload.error.password_protected',
  file_missing: 'upload.error.file_missing',
  source_type: 'upload.error.source_type',
  source_small: 'upload.error.source_small',
  source_large: 'upload.error.source_large',
  upload_expired: 'upload.error.upload_expired',
  too_many_uploads: 'upload.error.too_many_uploads',
  document_not_needed: 'upload.error.document_not_needed',
  draft_changed: 'upload.error.draft_changed',
  drive_not_open: 'upload.error.drive_not_open',
  // A link or a confirm after the final submit (R1-16 lead decision L7).
  application_submitted: 'submit.locked',
  storage_unavailable: 'upload.error.storage_unavailable',
  network: 'upload.error.network',
  failed: 'upload.error.failed',
};

const WRONG_TYPE_KEYS: Readonly<Record<string, MessageKey>> = {
  'application/pdf': 'upload.error.wrong_type.pdf',
  'image/jpeg': 'upload.error.wrong_type.jpeg',
};

/** The text with Bengali digits on a Bengali page. */
export function digits(text: string, lang: Lang): string {
  return lang === 'bn' ? toBengaliDigits(text) : text;
}

/**
 * The size of a chosen or stored file with the unit of the chips (R1-60, lead review): KB below
 * 1 MB, then MB with 1 decimal; `কেবি` and `এমবি` on a Bengali page.
 */
export function fileSizeText(bytes: number, lang: Lang): string {
  const kb = Math.round(bytes / 1024);
  if (kb < 1024) return t(lang, 'upload.size.kb', { size: formatNumber(kb, lang) });
  return t(lang, 'upload.size.mb', { size: digits((bytes / (1024 * 1024)).toFixed(1), lang) });
}

/** KB (1 KB is 1024 bytes) with 1 decimal when the value is not whole. */
export function kbText(bytes: number, lang: Lang): string {
  const kb = Math.round((bytes / 1024) * 10) / 10;
  return digits(String(kb), lang);
}

/** The size of the file: it never shows the limit that it breaks (up above the maximum, down below the minimum). */
function sizeText(bytes: number, limits: SlotLimits, lang: Lang): string {
  const nearest = Math.round((bytes / 1024) * 10) / 10;
  const tenths = (bytes / 1024) * 10;
  if (bytes > limits.maxBytes && nearest <= limits.maxBytes / 1024) {
    return digits(String(Math.ceil(tenths) / 10), lang);
  }
  if (bytes < limits.minBytes && nearest >= limits.minBytes / 1024) {
    return digits(String(Math.floor(tenths) / 10), lang);
  }
  return kbText(bytes, lang);
}

/** The text of a code with the limits in KB (1 decimal for the file size). */
export function uploadErrorText(
  lang: Lang,
  code: string,
  context: {
    title: string;
    limits: SlotLimits;
    sizeBytes?: number;
    expected?: string;
    editLater?: boolean;
  },
): string {
  const { title, limits } = context;
  // The drive has an edit window: the lock text does not say that no change is possible.
  if (code === 'application_submitted' && context.editLater === true) {
    return t(lang, 'submit.lockedEdit');
  }
  if (code === 'too_small' || code === 'too_large') {
    return t(lang, code === 'too_small' ? 'upload.error.too_small' : 'upload.error.too_large', {
      title,
      min: kbText(limits.minBytes, lang),
      max: kbText(limits.maxBytes, lang),
      size: sizeText(context.sizeBytes ?? 0, limits, lang),
    });
  }
  if (code === 'wrong_dimensions' && limits.widthPx !== null && limits.heightPx !== null) {
    return t(lang, 'upload.error.wrong_dimensions', {
      width: digits(String(limits.widthPx), lang),
      height: digits(String(limits.heightPx), lang),
    });
  }
  if (code === 'wrong_type' && context.expected !== undefined) {
    const key = Object.hasOwn(WRONG_TYPE_KEYS, context.expected)
      ? WRONG_TYPE_KEYS[context.expected]
      : undefined;
    if (key !== undefined) return t(lang, key);
  }
  const key = Object.hasOwn(PLAIN_KEYS, code) ? PLAIN_KEYS[code] : undefined;
  return t(lang, key ?? 'upload.error.failed');
}
