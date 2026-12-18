// The barcode reader of the legacy PDF checks (R1-76). It reads the bars of a page from the filled
// rectangles of pdf-read.ts and decodes them with its own Code 39 table: it does not use the
// table of the product. The table is the 9-element pattern of each character of ISO/IEC 16388
// (1 is a wide element, 0 a narrow element; bar, space, bar, space, bar, space, bar, space, bar).
import type { PdfRectItem } from './pdf-read';

// prettier-ignore
const PATTERNS: Readonly<Record<string, string>> = {
  '000110100': '0', '100100001': '1', '001100001': '2', '101100000': '3', '000110001': '4',
  '100110000': '5', '001110000': '6', '000100101': '7', '100100100': '8', '001100100': '9',
  '100001001': 'A', '001001001': 'B', '101001000': 'C', '000011001': 'D', '100011000': 'E',
  '001011000': 'F', '000001101': 'G', '100001100': 'H', '001001100': 'I', '000011100': 'J',
  '100000011': 'K', '001000011': 'L', '101000010': 'M', '000010011': 'N', '100010010': 'O',
  '001010010': 'P', '000000111': 'Q', '100000110': 'R', '001000110': 'S', '000010110': 'T',
  '110000001': 'U', '011000001': 'V', '111000000': 'W', '010010001': 'X', '110010000': 'Y',
  '011010000': 'Z', '010000101': '-', '110000100': '.', '011000100': ' ', '010101000': '$',
  '010100010': '/', '010001010': '+', '000101010': '%', '010010100': '*',
};

/** A bar of a barcode: a black rectangle of a height of 15 pt or more and a width of less than 2 pt. */
function isBar(rect: PdfRectItem): boolean {
  return rect.height >= 15 && rect.width < 2 && rect.fill.every((part) => part < 0.2);
}

/**
 * The characters of the bars (left to right), with the start and the stop character, or '' when
 * the bars are not a Code 39 text. Bars that touch are 1 bar, as on paper.
 */
function decode(bars: readonly { x: number; end: number }[]): string {
  const merged: { x: number; end: number }[] = [];
  for (const bar of bars) {
    const last = merged.at(-1);
    if (last !== undefined && bar.x - last.end < 0.05) last.end = Math.max(last.end, bar.end);
    else merged.push({ ...bar });
  }
  // The widths of the elements: bar, space, bar, ... (the space is the gap to the next bar).
  const elements: number[] = [];
  merged.forEach((bar, index) => {
    if (index > 0) elements.push(bar.x - (merged[index - 1]?.end ?? bar.x));
    elements.push(bar.end - bar.x);
  });
  const widths = merged.map((bar) => bar.end - bar.x);
  const narrow = Math.min(...widths);
  const wide = Math.max(...widths);
  if (wide < narrow * 1.5) return '';
  const limit = (narrow + wide) / 2;
  // Each character is 9 elements, and 1 narrow space comes between 2 characters.
  if ((elements.length + 1) % 10 !== 0) return '';
  let text = '';
  for (let at = 0; at < elements.length; at += 10) {
    const pattern = elements
      .slice(at, at + 9)
      .map((width) => (width > limit ? '1' : '0'))
      .join('');
    const character = PATTERNS[pattern];
    const gap = elements[at + 9];
    if (character === undefined || (gap !== undefined && gap > limit)) return '';
    text += character;
  }
  return text;
}

/**
 * The barcodes of a page: the bars in groups by their y and their height (± 1 pt), each group of
 * 10 bars or more (a start and a stop character) decoded. x is the left side of the first bar, y
 * the bottom of the bars, in points. A group that is not a Code 39 text has the text ''.
 */
export function barcodesOf(
  rects: readonly PdfRectItem[],
): { x: number; y: number; width: number; height: number; text: string }[] {
  const groups: PdfRectItem[][] = [];
  for (const rect of rects.filter(isBar)) {
    const group = groups.find(
      (items) =>
        Math.abs((items[0]?.y ?? 0) - rect.y) < 1 &&
        Math.abs((items[0]?.height ?? 0) - rect.height) < 1,
    );
    if (group === undefined) groups.push([rect]);
    else group.push(rect);
  }
  return groups
    .filter((group) => group.length >= 10)
    .map((group) => {
      const bars = group
        .map((rect) => ({ x: rect.x, end: rect.x + rect.width }))
        .sort((a, b) => a.x - b.x);
      const x = bars[0]?.x ?? 0;
      const y = Math.min(...group.map((rect) => rect.y));
      return {
        x,
        y,
        width: Math.max(...bars.map((bar) => bar.end)) - x,
        height: Math.max(...group.map((rect) => rect.y + rect.height)) - y,
        text: decode(bars),
      };
    });
}
