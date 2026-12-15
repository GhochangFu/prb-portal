// The file rules of a slot as short texts (R1-60, revamp §8.1, §8.2, §8.6): the 4 chips of the
// photo and the signature card, the caution text with the limits of the drive, and the "File rules"
// text of a document row. The cm size is the fixed print size of the kind (PRINT_CM). Pure.
import type { SlotLimits } from '@prb/application/form';
import { t, type Lang, type MessageKey } from '@prb/ui';
import { digits, kbText } from './messages';
import { PRINT_CM } from './print-size';

const CHIP_KEYS: Readonly<Record<string, MessageKey>> = {
  'image/jpeg': 'upload.chip.jpeg',
  'application/pdf': 'upload.chip.pdf',
};

function typeNames(limits: SlotLimits, lang: Lang): string[] {
  return limits.contentTypes
    .map((type) => (Object.hasOwn(CHIP_KEYS, type) ? CHIP_KEYS[type] : undefined))
    .filter((key) => key !== undefined)
    .map((key) => t(lang, key));
}

/** "JPEG", "PDF or JPEG", "PDF, JPEG or PNG". */
function typesText(limits: SlotLimits, lang: Lang): string {
  const names = typeNames(limits, lang);
  const last = names.at(-1);
  if (last === undefined) return '';
  if (names.length === 1) return last;
  return t(lang, 'upload.rules.typesOr', { a: names.slice(0, -1).join(', '), b: last });
}

function sizeText(limits: SlotLimits, lang: Lang): string {
  return t(lang, 'upload.specSize', {
    min: kbText(limits.minBytes, lang),
    max: kbText(limits.maxBytes, lang),
  });
}

function pixelsText(limits: SlotLimits, lang: Lang): string {
  return t(lang, 'upload.specPixels', {
    width: digits(String(limits.widthPx ?? 0), lang),
    height: digits(String(limits.heightPx ?? 0), lang),
  });
}

function cmText(kind: 'photo' | 'signature', lang: Lang): string {
  const { widthCm, heightCm } = PRINT_CM[kind];
  return t(lang, 'upload.chip.cm', {
    width: digits(String(widthCm), lang),
    height: digits(String(heightCm), lang),
  });
}

/** photo and signature: [JPEG, "10 KB to 50 KB", "138 × 177 pixels", "3.5 cm × 4.5 cm"]. The cm chip is PRINT_CM of the kind (fixed). */
export function chipsOf(kind: 'photo' | 'signature', limits: SlotLimits, lang: Lang): string[] {
  return [
    typesText(limits, lang),
    sizeText(limits, lang),
    pixelsText(limits, lang),
    cmText(kind, lang),
  ];
}

/** A document: "PDF, 100 KB to 300 KB"; 2 types: "PDF or JPEG, 50 KB to 500 KB". */
export function fileRulesText(limits: SlotLimits, lang: Lang): string {
  return t(lang, 'upload.rules.line', {
    types: typesText(limits, lang),
    size: sizeText(limits, lang),
  });
}

/** The caution text of a card with the limits of the drive (upload.photo.caution, upload.signature.caution). */
/** The caution of the crop window: the same rule, with "the frame" of the window (lead review). */
export function cropCautionOf(kind: 'photo' | 'signature', limits: SlotLimits, lang: Lang): string {
  const pixels = pixelsText(limits, lang);
  const cm = cmText(kind, lang);
  return kind === 'photo'
    ? t(lang, 'upload.crop.cautionPhoto', { pixels, cm })
    : t(lang, 'upload.crop.cautionSignature', { size: sizeText(limits, lang), pixels, cm });
}

export function cautionOf(kind: 'photo' | 'signature', limits: SlotLimits, lang: Lang): string {
  const pixels = pixelsText(limits, lang);
  const cm = cmText(kind, lang);
  return kind === 'photo'
    ? t(lang, 'upload.photo.caution', { pixels, cm })
    : t(lang, 'upload.signature.caution', { size: sizeText(limits, lang), pixels, cm });
}
