// The check of the chosen file in the browser, before any request (design §12.1).
import type { SlotLimits } from '@prb/application/form';

/** The largest source of a photo or a signature: 15 MB. */
export const SOURCE_MAX_BYTES = 15 * 1024 * 1024;

export type SourceCode =
  'source_type' | 'source_small' | 'source_large' | 'too_small' | 'too_large';

const IMAGE_TYPES: readonly string[] = ['image/jpeg', 'image/png'];

/** A photo or signature source: JPEG or PNG, at most 15 MB, at least the pixel size of the limits. */
export function checkImageSource(
  limits: SlotLimits,
  source: { type: string; sizeBytes: number; widthPx: number; heightPx: number },
): SourceCode | null {
  if (!IMAGE_TYPES.includes(source.type)) return 'source_type';
  if (source.sizeBytes > SOURCE_MAX_BYTES) return 'source_large';
  if (
    (limits.widthPx !== null && source.widthPx < limits.widthPx) ||
    (limits.heightPx !== null && source.heightPx < limits.heightPx)
  ) {
    return 'source_small';
  }
  return null;
}

/** A document: a type of the limits and a size in the limits. */
export function checkDocumentSource(
  limits: SlotLimits,
  source: { type: string; sizeBytes: number },
): SourceCode | null {
  if (!limits.contentTypes.includes(source.type)) return 'source_type';
  if (source.sizeBytes < limits.minBytes) return 'too_small';
  if (source.sizeBytes > limits.maxBytes) return 'too_large';
  return null;
}
