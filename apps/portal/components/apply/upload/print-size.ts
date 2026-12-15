// The print size of the photo and the signature (R1-60, revamp §8.5): the crop dialog shows a
// preview of this size at 96 CSS px for each inch (the CSS inch). Pure: no browser call.

/** The print size of each picture kind, in cm. */
export const PRINT_CM = {
  photo: { widthCm: 3.5, heightCm: 4.5 },
  signature: { widthCm: 9.2, heightCm: 2.4 },
} as const;

/** CSS px for each inch. */
const PX_PER_INCH = 96;
/** cm for each inch. */
const CM_PER_INCH = 2.54;

/** 96 CSS px for each inch, 2.54 cm for each inch. cssPxOfCm(3.5) is 132.28 (2 decimals). */
export function cssPxOfCm(cm: number): number {
  return Math.round(((cm * PX_PER_INCH) / CM_PER_INCH) * 100) / 100;
}
