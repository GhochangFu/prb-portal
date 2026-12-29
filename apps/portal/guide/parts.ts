// A tall screen becomes more than 1 picture (R1-144): the pointer has at most 8 fields in 1
// picture, and the picture stays readable on a phone.
import type { GuideBox } from '../lib/guide-format.ts';

export interface PlacedField {
  id: string;
  /** The box on the page, in CSS pixels. */
  desktop: GuideBox;
  phone?: GuideBox | undefined;
}

export const MAX_FIELDS = 8;
/** The largest distance from the top of the first field to the end of the last one, CSS pixels. */
const MAX_HEIGHT = { desktop: 1300, phone: 1900 } as const;

function heightOf(boxes: readonly GuideBox[]): number {
  if (boxes.length === 0) return 0;
  return Math.max(...boxes.map((b) => b.y + b.h)) - Math.min(...boxes.map((b) => b.y));
}

function fits(fields: readonly PlacedField[]): boolean {
  const phones = fields.flatMap(({ phone }) => (phone === undefined ? [] : [phone]));
  return (
    fields.length <= MAX_FIELDS &&
    heightOf(fields.map(({ desktop }) => desktop)) <= MAX_HEIGHT.desktop &&
    heightOf(phones) <= MAX_HEIGHT.phone
  );
}

// The fields that are side by side on the desktop.
function rowsOf<T extends PlacedField>(fields: readonly T[]): T[][] {
  const rows: T[][] = [];
  let end = -1;
  for (const field of fields) {
    const { y, h } = field.desktop;
    const row = rows.at(-1);
    if (row === undefined || y >= end) rows.push([field]);
    else row.push(field);
    end = row === undefined || y >= end ? y + h : Math.max(end, y + h);
  }
  return rows;
}

/** The fields in their order, in parts. A row stays in 1 part when it has at most 8 fields. */
export function partsOf<T extends PlacedField>(fields: readonly T[]): T[][] {
  const parts: T[][] = [];
  const add = (group: readonly T[]): void => {
    const last = parts.at(-1);
    if (last !== undefined && fits([...last, ...group])) last.push(...group);
    else parts.push([...group]);
  };
  for (const row of rowsOf(fields)) {
    if (row.length <= MAX_FIELDS) add(row);
    else for (const field of row) add([field]);
  }
  return parts;
}

/**
 * The box in the pixels of a picture. `corner` is the top left corner of the picture on the page and
 * `scale` the number of pixels of 1 CSS pixel. `undefined`: the box is not in the picture.
 */
export function boxInPicture(
  box: GuideBox,
  corner: { x: number; y: number },
  scale: number,
  picture: { width: number; height: number },
): GuideBox | undefined {
  const at = (value: number, max: number): number =>
    Math.min(max, Math.max(0, Math.round(value * scale)));
  const x = at(box.x - corner.x, picture.width);
  const y = at(box.y - corner.y, picture.height);
  const w = at(box.x + box.w - corner.x, picture.width) - x;
  const h = at(box.y + box.h - corner.y, picture.height) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : undefined;
}
