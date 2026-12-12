// The parts of a slot of the upload step (R1-15) that the server page and the client fields use:
// the kind, the id of the field and the rules under the title.
import { parseSlot, type SlotLimits } from '@prb/application/form';
import { t, type FileUploadKind, type Lang, type MessageKey } from '@prb/ui';
import { digits, kbText } from './messages';

const TYPE_KEYS: Readonly<Record<string, MessageKey>> = {
  'image/jpeg': 'upload.specType.jpeg',
  'application/pdf': 'upload.specType.pdf',
};

/** The id of the field of a slot: the error summary links to it. */
export function fieldIdOf(slot: string): string {
  return `rb-upload-${slot}`;
}

/** The kind of FileUpload of a slot. */
export function kindOf(slot: string): FileUploadKind {
  const parsed = parseSlot(slot);
  return parsed === 'photo' || parsed === 'signature' ? parsed : 'document';
}

/** The rules of the slot under the title: the type, the KB range and the pixel size. */
export function specOf(limits: SlotLimits, lang: Lang): string[] {
  const types = limits.contentTypes
    .map((type) => (Object.hasOwn(TYPE_KEYS, type) ? TYPE_KEYS[type] : undefined))
    .filter((key) => key !== undefined)
    .map((key) => t(lang, key));
  const lines = [
    ...(types.length === 0 ? [] : [types.join(', ')]),
    t(lang, 'upload.specSize', {
      min: kbText(limits.minBytes, lang),
      max: kbText(limits.maxBytes, lang),
    }),
  ];
  if (limits.widthPx !== null && limits.heightPx !== null) {
    lines.push(
      t(lang, 'upload.specPixels', {
        width: digits(String(limits.widthPx), lang),
        height: digits(String(limits.heightPx), lang),
      }),
    );
  }
  return lines;
}
