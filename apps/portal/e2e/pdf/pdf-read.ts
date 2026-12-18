// The readers of a PDF for the PDF checks of R1-17 (Node side of the spec). pdf.js (legacy build)
// reads the pages and the images. The text, the fonts and the glyph IDs come from a small reader
// of the objects of the file, because pdf.js does not read the /ActualText spans that Chromium
// (Skia) writes for the Bengali clusters: without them a pre-base vowel sign comes before its
// consonant, and a conjunct gives U+0000.
import { inflateSync } from 'node:zlib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';

interface PdfObject {
  dict: string;
  stream: Buffer | undefined;
}

/** The objects of the file by number. Each FlateDecode stream is inflated. */
function readObjects(bytes: Uint8Array): Map<number, PdfObject> {
  const buffer = Buffer.from(bytes);
  const text = buffer.toString('latin1');
  const objects = new Map<number, PdfObject>();
  const head = /(\d+) 0 obj\s*/g;
  let match: RegExpExecArray | null;
  while ((match = head.exec(text)) !== null) {
    const start = head.lastIndex;
    const streamAt = text.indexOf('stream', start);
    const endAt = text.indexOf('endobj', start);
    if (streamAt === -1 || (endAt !== -1 && endAt < streamAt)) {
      objects.set(Number(match[1]), { dict: text.slice(start, endAt), stream: undefined });
      head.lastIndex = endAt;
      continue;
    }
    const dict = text.slice(start, streamAt);
    let dataAt = streamAt + 'stream'.length;
    if (text[dataAt] === '\r') dataAt += 1;
    if (text[dataAt] === '\n') dataAt += 1;
    const length = /\/Length (\d+)(?!\d| 0 R)/.exec(dict);
    const dataEnd =
      length === null ? text.indexOf('endstream', dataAt) : dataAt + Number(length[1]);
    let stream = buffer.subarray(dataAt, dataEnd);
    if (/\/Filter\s*\/FlateDecode/.test(dict)) stream = inflateSync(stream);
    objects.set(Number(match[1]), { dict, stream });
    head.lastIndex = text.indexOf('endobj', dataEnd);
  }
  return objects;
}

// The fixed keys that the reader follows: 1 literal pattern each (no RegExp from a value).
const REF_PATTERNS = {
  XObject: /\/XObject\s+(\d+) 0 R/,
  Pages: /\/Pages\s+(\d+) 0 R/,
  FontDescriptor: /\/FontDescriptor\s+(\d+) 0 R/,
  ToUnicode: /\/ToUnicode\s+(\d+) 0 R/,
  Contents: /\/Contents\s+(\d+) 0 R/,
  Resources: /\/Resources\s+(\d+) 0 R/,
  Font: /\/Font\s+(\d+) 0 R/,
} as const;
const INLINE_PATTERNS = {
  Resources: /\/Resources\s*<<([^<>]*)>>/,
  Font: /\/Font\s*<<([^<>]*)>>/,
  XObject: /\/XObject\s*<<([^<>]*)>>/,
} as const;

function refOf(dict: string, key: keyof typeof REF_PATTERNS): number | undefined {
  const match = REF_PATTERNS[key].exec(dict);
  return match === null ? undefined : Number(match[1]);
}

/** The text of an inline dictionary `/<key> << ... >>` (no nested dictionary inside), or of its object. */
function subDict(
  objects: Map<number, PdfObject>,
  dict: string,
  key: keyof typeof INLINE_PATTERNS,
): string {
  const inline = INLINE_PATTERNS[key].exec(dict);
  if (inline !== null) return inline[1] ?? '';
  const ref = refOf(dict, key);
  return ref === undefined ? '' : (objects.get(ref)?.dict ?? '');
}

/** The page objects in the order of the page tree. */
function pageObjects(objects: Map<number, PdfObject>): PdfObject[] {
  const catalog = [...objects.values()].find((object) => /\/Type\s*\/Catalog/.test(object.dict));
  const root = catalog === undefined ? undefined : refOf(catalog.dict, 'Pages');
  const pages: PdfObject[] = [];
  const walk = (id: number): void => {
    const node = objects.get(id);
    if (node === undefined) return;
    if (/\/Type\s*\/Pages/.test(node.dict)) {
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(node.dict)?.[1] ?? '';
      for (const kid of kids.matchAll(/(\d+) 0 R/g)) walk(Number(kid[1]));
    } else {
      pages.push(node);
    }
  };
  if (root !== undefined) walk(root);
  return pages;
}

interface FontInfo {
  name: string;
  embedded: boolean;
  /** Glyph ID (4 hex digits, upper case) to text. */
  toUnicode: Map<string, string>;
}

function utf16(hex: string): string {
  return Buffer.from(hex, 'hex').swap16().toString('utf16le');
}

function readCMap(source: string): Map<string, string> {
  const map = new Map<string, string>();
  const key = (value: number): string => value.toString(16).toUpperCase().padStart(4, '0');
  for (const block of source.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) {
    for (const pair of (block[1] ?? '').matchAll(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]*)>/g)) {
      map.set(key(parseInt(pair[1] ?? '0', 16)), utf16(pair[2] ?? ''));
    }
  }
  for (const block of source.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    const lines = (block[1] ?? '').matchAll(
      /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]*)>|\[([^\]]*)\])/g,
    );
    for (const line of lines) {
      const low = parseInt(line[1] ?? '0', 16);
      const high = parseInt(line[2] ?? '0', 16);
      if (line[3] !== undefined) {
        const base = Buffer.from(line[3], 'hex');
        for (let code = low; code <= high; code += 1) {
          const target = Buffer.from(base);
          target.writeUInt16BE(
            target.readUInt16BE(target.length - 2) + code - low,
            target.length - 2,
          );
          map.set(key(code), utf16(target.toString('hex')));
        }
      } else {
        const targets = [...(line[4] ?? '').matchAll(/<([0-9A-Fa-f]*)>/g)];
        targets.forEach((target, index) => map.set(key(low + index), utf16(target[1] ?? '')));
      }
    }
  }
  return map;
}

function fontOf(objects: Map<number, PdfObject>, id: number): FontInfo {
  const font = objects.get(id)?.dict ?? '';
  const name = /\/BaseFont\s*\/([^\s/<>[\]]+)/.exec(font)?.[1] ?? '';
  const descendant = /\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(font);
  const cidFont = descendant === null ? font : (objects.get(Number(descendant[1]))?.dict ?? '');
  const descriptorId = refOf(cidFont, 'FontDescriptor');
  const descriptor = descriptorId === undefined ? '' : (objects.get(descriptorId)?.dict ?? '');
  const embedded = /\/FontFile[23]?\s+\d+ 0 R/.test(descriptor);
  const toUnicodeId = refOf(font, 'ToUnicode');
  const cmap = toUnicodeId === undefined ? undefined : objects.get(toUnicodeId)?.stream;
  return {
    name,
    embedded,
    toUnicode: cmap === undefined ? new Map<string, string>() : readCMap(cmap.toString('latin1')),
  };
}

type Matrix = [number, number, number, number, number, number];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[1] * n[2],
    m[0] * n[1] + m[1] * n[3],
    m[2] * n[0] + m[3] * n[2],
    m[2] * n[1] + m[3] * n[3],
    m[4] * n[0] + m[5] * n[2] + n[4],
    m[4] * n[1] + m[5] * n[3] + n[5],
  ];
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];

/** A drawn text piece: 1 glyph, or the /ActualText of a span of glyphs. */
interface TextPiece {
  text: string;
  font: string;
  x: number;
  y: number;
  glyphs: string[];
}

function tokens(content: string): string[] {
  return (
    content.match(
      /<<|>>|<[0-9A-Fa-f\s]*>|\((?:\\.|[^\\)])*\)|\[|\]|\/[^\s/<>[\]()]+|[-+]?\d*\.?\d+|[A-Za-z'"*]+/g,
    ) ?? []
  );
}

/** The text pieces of 1 page, with the position of each piece on the page. */
function pagePieces(objects: Map<number, PdfObject>, page: PdfObject): TextPiece[] {
  const resources = subDict(objects, page.dict, 'Resources');
  const resourceText =
    resources === '' ? (/\/Resources\s*<<([\s\S]*)>>/.exec(page.dict)?.[1] ?? '') : resources;
  const fontDict = subDict(objects, resourceText, 'Font');
  const fonts = new Map<string, FontInfo>();
  for (const entry of fontDict.matchAll(/\/([^\s/<>[\]]+)\s+(\d+) 0 R/g)) {
    fonts.set(entry[1] ?? '', fontOf(objects, Number(entry[2])));
  }
  const contentIds = /\/Contents\s*\[([^\]]*)\]/.exec(page.dict)?.[1] ?? '';
  const ids = [...contentIds.matchAll(/(\d+) 0 R/g)].map((item) => Number(item[1]));
  const single = refOf(page.dict, 'Contents');
  if (ids.length === 0 && single !== undefined) ids.push(single);
  const content = ids.map((id) => objects.get(id)?.stream?.toString('latin1') ?? '').join('\n');

  const pieces: TextPiece[] = [];
  const stack: Matrix[] = [];
  let ctm: Matrix = IDENTITY;
  let line: Matrix = IDENTITY;
  // The origin of the run (BT or Tm): its y is the baseline of each glyph of the run. A Td can
  // move a mark glyph up or down; that glyph stays on the line of its run.
  let origin: Matrix = IDENTITY;
  let font: FontInfo | undefined;
  let span: TextPiece | undefined;
  let operands: string[] = [];
  const at = (): { x: number; y: number } => {
    return { x: multiply(line, ctm)[4], y: multiply(origin, ctm)[5] };
  };
  const show = (hex: string): void => {
    const glyphs = hex.replace(/\s/g, '').toUpperCase().match(/.{4}/g) ?? [];
    if (span !== undefined) {
      if (span.glyphs.length === 0) Object.assign(span, at(), { font: font?.name ?? '' });
      span.glyphs.push(...glyphs);
      return;
    }
    for (const glyph of glyphs) {
      pieces.push({
        text: font?.toUnicode.get(glyph) ?? '',
        font: font?.name ?? '',
        ...at(),
        glyphs: [glyph],
      });
    }
  };
  for (const token of tokens(content)) {
    if (!/^[A-Za-z'"*]+$/.test(token) || token === 'true' || token === 'false') {
      operands.push(token);
      continue;
    }
    const numbers = operands.map(Number);
    switch (token) {
      case 'q':
        stack.push(ctm);
        break;
      case 'Q':
        ctm = stack.pop() ?? IDENTITY;
        break;
      case 'cm':
        ctm = multiply(numbers.slice(-6) as Matrix, ctm);
        break;
      case 'BT':
        line = IDENTITY;
        origin = IDENTITY;
        break;
      case 'Tm':
        line = numbers.slice(-6) as Matrix;
        origin = line;
        break;
      case 'Td':
      case 'TD':
        line = multiply([1, 0, 0, 1, numbers.at(-2) ?? 0, numbers.at(-1) ?? 0], line);
        break;
      case 'Tf':
        font = fonts.get((operands.at(-2) ?? '').slice(1));
        break;
      case 'Tj':
      case "'":
      case '"': {
        const string = operands.at(-1) ?? '';
        if (string.startsWith('<')) show(string.slice(1, -1));
        break;
      }
      case 'TJ':
        for (const item of operands) if (item.startsWith('<')) show(item.slice(1, -1));
        break;
      case 'BDC': {
        const actual = /\/ActualText\s*<FEFF([0-9A-Fa-f]*)>/i.exec(operands.join(' '));
        if (actual !== null) {
          span = { text: utf16(actual[1] ?? ''), font: '', x: 0, y: 0, glyphs: [] };
        }
        break;
      }
      case 'EMC':
        if (span !== undefined) {
          if (span.glyphs.length > 0) pieces.push(span);
          span = undefined;
        }
        break;
      default:
        break;
    }
    operands = [];
  }
  return pieces;
}

/** The text lines of each page: the pieces with the same baseline, from left to right. */
function pageLines(pieces: TextPiece[]): TextPiece[][] {
  const lines: { y: number; pieces: TextPiece[] }[] = [];
  for (const piece of pieces) {
    const line = lines.find((item) => Math.abs(item.y - piece.y) < 0.5);
    if (line === undefined) lines.push({ y: piece.y, pieces: [piece] });
    else line.pieces.push(piece);
  }
  return lines
    .sort((a, b) => b.y - a.y)
    .map((line) => line.pieces.map((piece, index) => ({ piece, index })))
    .map((line) =>
      line.sort((a, b) => a.piece.x - b.piece.x || a.index - b.index).map((item) => item.piece),
    );
}

function allPieces(bytes: Uint8Array): TextPiece[][][] {
  const objects = readObjects(bytes);
  return pageObjects(objects).map((page) => pageLines(pagePieces(objects, page)));
}

/** The text of each page, in reading order, joined by '\n'. */
export function pdfText(bytes: Uint8Array): Promise<string> {
  const pages = allPieces(bytes);
  return Promise.resolve(
    pages
      .map((lines) => lines.map((line) => line.map((piece) => piece.text).join('')).join('\n'))
      .join('\n'),
  );
}

/** Each drawn text piece (a glyph, or an /ActualText span) with the name of its font. */
export function pdfTextRuns(bytes: Uint8Array): { text: string; font: string }[] {
  return allPieces(bytes)
    .flat(2)
    .map((piece) => ({ text: piece.text, font: piece.font }));
}

/** The names of the fonts of the PDF and if each one is embedded. */
export function pdfFonts(bytes: Uint8Array): Promise<{ name: string; embedded: boolean }[]> {
  const objects = readObjects(bytes);
  const fonts: { name: string; embedded: boolean }[] = [];
  for (const [id, object] of objects) {
    // The top fonts only: a CIDFontType2 font is the descendant of a Type0 font.
    if (!/\/Type\s*\/Font\b/.test(object.dict) || /\/CIDFontType/.test(object.dict)) continue;
    const font = fontOf(objects, id);
    fonts.push({ name: font.name, embedded: font.embedded });
  }
  return Promise.resolve(fonts);
}

function openPdf(bytes: Uint8Array) {
  return getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
}

/** The pages: width and height in points. */
export async function pdfPages(bytes: Uint8Array): Promise<{ width: number; height: number }[]> {
  const task = openPdf(bytes);
  try {
    const document = await task.promise;
    const pages: { width: number; height: number }[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
      pages.push({ width: x1 - x0, height: y1 - y0 });
    }
    return pages;
  } finally {
    await task.destroy();
  }
}

/** The pixel sizes of the image objects (the paintImageXObject operations). */
export async function pdfImages(bytes: Uint8Array): Promise<{ width: number; height: number }[]> {
  const task = openPdf(bytes);
  try {
    const document = await task.promise;
    const images: { width: number; height: number }[] = [];
    for (let number = 1; number <= document.numPages; number += 1) {
      const page = await document.getPage(number);
      const list = await page.getOperatorList();
      list.fnArray.forEach((operation, index) => {
        if (operation !== OPS.paintImageXObject) return;
        const args = list.argsArray[index] as [string, number, number];
        images.push({ width: args[1], height: args[2] });
      });
    }
    return images;
  } finally {
    await task.destroy();
  }
}

/** The bytes of the PDF with each FlateDecode stream inflated, as latin1 text. */
export function pdfRaw(bytes: Uint8Array): string {
  const objects = readObjects(bytes);
  const parts = [Buffer.from(bytes).toString('latin1')];
  for (const object of objects.values()) {
    if (object.stream !== undefined) parts.push(object.stream.toString('latin1'));
  }
  return parts.join('\n');
}

/** The 4-hex-digit glyph IDs of each text string of the content streams. */
export function pdfGlyphIds(bytes: Uint8Array): string[] {
  return allPieces(bytes)
    .flat(2)
    .flatMap((piece) => piece.glyphs);
}

// ---------------------------------------------------------------------------------------------
// The drawn items of each page (R1-76): the text items with their position, size and fill, the
// filled rectangles and the images. This reader is separate from the reader above, so that the
// values of pdfText and of the other readers of R1-17 do not change.

/** A drawn text item: 1 glyph, or the /ActualText of a span of glyphs. */
export interface PdfTextItem {
  text: string;
  font: string;
  /** The start of the item on the baseline, in points from the left. */
  x: number;
  /** The baseline, in points from the bottom. */
  y: number;
  /** The advance width of the item, in points. */
  width: number;
  size: number;
  fill: [number, number, number];
  order: number;
}

export interface PdfRectItem {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: [number, number, number];
  order: number;
}

export interface PdfImageItem {
  widthPx: number;
  heightPx: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PageItems {
  texts: PdfTextItem[];
  rects: PdfRectItem[];
  images: PdfImageItem[];
}

type Rgb = [number, number, number];

/** The glyph widths (/W and /DW of the CIDFont), in 1/1000 of the font size. */
function widthsOf(objects: Map<number, PdfObject>, fontId: number): (glyph: string) => number {
  const font = objects.get(fontId)?.dict ?? '';
  const descendant = /\/DescendantFonts\s*\[\s*(\d+) 0 R/.exec(font);
  const cidFont = descendant === null ? font : (objects.get(Number(descendant[1]))?.dict ?? '');
  const fallback = Number(/\/DW\s+([\d.]+)/.exec(cidFont)?.[1] ?? '1000');
  const widths = new Map<number, number>();
  const list = /\/W\s*\[([\s\S]*?)\]\s*(?:\/|>>)/.exec(cidFont)?.[1] ?? '';
  const parts = list.match(/\[[^\]]*\]|[-+]?\d*\.?\d+/g) ?? [];
  for (let index = 0; index < parts.length;) {
    const first = Number(parts[index]);
    const next = parts[index + 1] ?? '';
    if (next.startsWith('[')) {
      const values = next.slice(1, -1).trim().split(/\s+/).filter(Boolean).map(Number);
      values.forEach((value, offset) => widths.set(first + offset, value));
      index += 2;
    } else {
      const last = Number(next);
      const value = Number(parts[index + 2]);
      for (let code = first; code <= last; code += 1) widths.set(code, value);
      index += 3;
    }
  }
  return (glyph) => widths.get(parseInt(glyph, 16)) ?? fallback;
}

interface DrawFont {
  info: FontInfo;
  width: (glyph: string) => number;
}

/** The fonts and the XObjects of a resource dictionary. */
function resourcesOf(objects: Map<number, PdfObject>, dict: string) {
  const inline = /\/Resources\s*<<([\s\S]*)>>/.exec(dict)?.[1];
  const ref = refOf(dict, 'Resources');
  const resources = inline ?? (ref === undefined ? '' : (objects.get(ref)?.dict ?? ''));
  const named = (key: 'Font' | 'XObject'): Map<string, number> => {
    const map = new Map<string, number>();
    for (const entry of subDict(objects, resources, key).matchAll(
      /\/([^\s/<>[\]]+)\s+(\d+) 0 R/g,
    )) {
      map.set(entry[1] ?? '', Number(entry[2]));
    }
    return map;
  };
  const fonts = new Map<string, DrawFont>();
  for (const [name, id] of named('Font')) {
    fonts.set(name, { info: fontOf(objects, id), width: widthsOf(objects, id) });
  }
  return { fonts, xObjects: named('XObject') };
}

function apply(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

/** The box of a rectangle of user space on the page. */
function boxOf(m: Matrix, x: number, y: number, width: number, height: number) {
  const points = [
    apply(m, x, y),
    apply(m, x + width, y),
    apply(m, x, y + height),
    apply(m, x + width, y + height),
  ];
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  const left = Math.min(...xs);
  const bottom = Math.min(...ys);
  return { x: left, y: bottom, width: Math.max(...xs) - left, height: Math.max(...ys) - bottom };
}

function colourOf(numbers: number[]): Rgb {
  if (numbers.length === 1) {
    const gray = numbers[0] ?? 0;
    return [gray, gray, gray];
  }
  if (numbers.length === 4) {
    const [c = 0, m = 0, y = 0, k = 0] = numbers;
    return [(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)];
  }
  const [r = 0, g = 0, b = 0] = numbers;
  return [r, g, b];
}

interface DrawState {
  ctm: Matrix;
  fill: Rgb;
  stroke: Rgb;
  lineWidth: number;
  font: DrawFont | undefined;
  size: number;
}

/** A part of a path: a rectangle, or a line of points. */
type PathPart =
  | { kind: 'rect'; x: number; y: number; w: number; h: number }
  | { kind: 'line'; points: [number, number][] };

/** The items of 1 content stream (a page or a form XObject), in the order of the operators. */
function drawContent(
  objects: Map<number, PdfObject>,
  content: string,
  dict: string,
  start: Matrix,
  out: PageItems,
  counter: { order: number },
  depth: number,
): void {
  const { fonts, xObjects } = resourcesOf(objects, dict);
  const stack: DrawState[] = [];
  let state: DrawState = {
    ctm: start,
    fill: [0, 0, 0],
    stroke: [0, 0, 0],
    lineWidth: 1,
    font: undefined,
    size: 0,
  };
  let textMatrix: Matrix = IDENTITY;
  let lineMatrix: Matrix = IDENTITY;
  // The origin of the run (BT or Tm): its y is the baseline of each glyph of the run (as in
  // pagePieces: a Td can move a mark glyph up or down; that glyph stays on the line of its run).
  let origin: Matrix = IDENTITY;
  let path: PathPart[] = [];
  // The marked content: an /ActualText span takes the glyphs up to its EMC.
  const marks: (PdfTextItem | undefined)[] = [];
  let span: PdfTextItem | undefined;
  let operands: string[] = [];

  const scale = (m: Matrix): { x: number; y: number } => ({
    x: Math.hypot(m[0], m[1]),
    y: Math.hypot(m[2], m[3]),
  });
  const show = (hex: string): void => {
    const glyphs = hex.replace(/\s/g, '').toUpperCase().match(/.{4}/g) ?? [];
    const font = state.font;
    for (const glyph of glyphs) {
      const render = multiply(textMatrix, state.ctm);
      const [x] = apply(render, 0, 0);
      const [, y] = apply(multiply(origin, state.ctm), 0, 0);
      const size = state.size * scale(render).y;
      const advance = ((font?.width(glyph) ?? 0) / 1000) * state.size;
      const width = advance * scale(render).x;
      if (span !== undefined) {
        if (span.font === '') {
          Object.assign(span, { font: font?.info.name ?? '', x, y, size, fill: state.fill });
        }
        span.width = Math.max(span.width, x + width - span.x);
      } else {
        out.texts.push({
          text: font?.info.toUnicode.get(glyph) ?? '',
          font: font?.info.name ?? '',
          x,
          y,
          width,
          size,
          fill: state.fill,
          order: counter.order,
        });
      }
      textMatrix = multiply([1, 0, 0, 1, advance, 0], textMatrix);
    }
  };
  const paint = (fill: boolean, stroke: boolean): void => {
    for (const part of path) {
      if (part.kind === 'rect') {
        if (fill) {
          out.rects.push({
            ...boxOf(state.ctm, part.x, part.y, part.w, part.h),
            fill: state.fill,
            order: counter.order,
          });
        }
        if (stroke) {
          // The 4 sides of a stroked rectangle.
          const half = state.lineWidth / 2;
          for (const [x, y, w, h] of [
            [part.x - half, part.y - half, part.w + state.lineWidth, state.lineWidth],
            [part.x - half, part.y + part.h - half, part.w + state.lineWidth, state.lineWidth],
            [part.x - half, part.y - half, state.lineWidth, part.h + state.lineWidth],
            [part.x + part.w - half, part.y - half, state.lineWidth, part.h + state.lineWidth],
          ] as const) {
            out.rects.push({
              ...boxOf(state.ctm, x, y, w, h),
              fill: state.stroke,
              order: counter.order,
            });
          }
        }
        continue;
      }
      if (fill && part.points.length > 2) {
        const xs = part.points.map((point) => point[0]);
        const ys = part.points.map((point) => point[1]);
        const x = Math.min(...xs);
        const y = Math.min(...ys);
        out.rects.push({
          ...boxOf(state.ctm, x, y, Math.max(...xs) - x, Math.max(...ys) - y),
          fill: state.fill,
          order: counter.order,
        });
      }
      if (stroke) {
        // Each straight line as a rectangle with the line width.
        for (let index = 1; index < part.points.length; index += 1) {
          const [x0, y0] = part.points[index - 1] ?? [0, 0];
          const [x1, y1] = part.points[index] ?? [0, 0];
          const half = state.lineWidth / 2;
          const box =
            y0 === y1
              ? boxOf(state.ctm, Math.min(x0, x1), y0 - half, Math.abs(x1 - x0), state.lineWidth)
              : boxOf(state.ctm, x0 - half, Math.min(y0, y1), state.lineWidth, Math.abs(y1 - y0));
          out.rects.push({ ...box, fill: state.stroke, order: counter.order });
        }
      }
    }
  };

  for (const token of tokens(content)) {
    if (!/^[A-Za-z'"*]+$/.test(token) || token === 'true' || token === 'false') {
      operands.push(token);
      continue;
    }
    const numbers = operands.map(Number);
    counter.order += 1;
    switch (token) {
      case 'q':
        stack.push({ ...state });
        break;
      case 'Q':
        state = stack.pop() ?? state;
        break;
      case 'cm':
        state.ctm = multiply(numbers.slice(-6) as Matrix, state.ctm);
        break;
      case 'w':
        state.lineWidth = numbers.at(-1) ?? 1;
        break;
      case 'rg':
      case 'g':
      case 'k':
      case 'sc':
      case 'scn':
        state.fill = colourOf(numbers.filter((value) => !Number.isNaN(value)));
        break;
      case 'RG':
      case 'G':
      case 'K':
      case 'SC':
      case 'SCN':
        state.stroke = colourOf(numbers.filter((value) => !Number.isNaN(value)));
        break;
      case 're': {
        const [x = 0, y = 0, w = 0, h = 0] = numbers.slice(-4);
        path.push({ kind: 'rect', x, y, w, h });
        break;
      }
      case 'm':
        path.push({ kind: 'line', points: [[numbers.at(-2) ?? 0, numbers.at(-1) ?? 0]] });
        break;
      case 'l':
      case 'c':
      case 'v':
      case 'y': {
        const last = path.at(-1);
        if (last?.kind === 'line') last.points.push([numbers.at(-2) ?? 0, numbers.at(-1) ?? 0]);
        break;
      }
      case 'f':
      case 'F':
      case 'f*':
        paint(true, false);
        path = [];
        break;
      case 'B':
      case 'B*':
      case 'b':
      case 'b*':
        paint(true, true);
        path = [];
        break;
      case 'S':
      case 's':
        paint(false, true);
        path = [];
        break;
      case 'n':
        path = [];
        break;
      case 'BT':
        textMatrix = IDENTITY;
        lineMatrix = IDENTITY;
        origin = IDENTITY;
        break;
      case 'Tm':
        lineMatrix = numbers.slice(-6) as Matrix;
        textMatrix = lineMatrix;
        origin = lineMatrix;
        break;
      case 'Td':
      case 'TD':
        lineMatrix = multiply([1, 0, 0, 1, numbers.at(-2) ?? 0, numbers.at(-1) ?? 0], lineMatrix);
        textMatrix = lineMatrix;
        break;
      case 'Tf':
        state.font = fonts.get((operands.at(-2) ?? '').slice(1));
        state.size = numbers.at(-1) ?? 0;
        break;
      case 'Tj':
      case "'":
      case '"': {
        const string = operands.at(-1) ?? '';
        if (string.startsWith('<')) show(string.slice(1, -1));
        break;
      }
      case 'TJ':
        for (const item of operands) {
          if (item.startsWith('<')) show(item.slice(1, -1));
          else if (/^[-+]?\d*\.?\d+$/.test(item)) {
            textMatrix = multiply([1, 0, 0, 1, (-Number(item) / 1000) * state.size, 0], textMatrix);
          }
        }
        break;
      case 'BDC':
      case 'BMC': {
        const actual =
          token === 'BDC' ? /\/ActualText\s*<FEFF([0-9A-Fa-f]*)>/i.exec(operands.join(' ')) : null;
        if (actual !== null && span === undefined) {
          span = {
            text: utf16(actual[1] ?? ''),
            font: '',
            x: 0,
            y: 0,
            width: 0,
            size: 0,
            fill: state.fill,
            order: counter.order,
          };
          marks.push(span);
        } else {
          marks.push(undefined);
        }
        break;
      }
      case 'EMC': {
        const mark = marks.pop();
        if (mark !== undefined && mark === span) {
          if (span.font !== '') out.texts.push(span);
          span = undefined;
        }
        break;
      }
      case 'Do': {
        const id = xObjects.get((operands.at(-1) ?? '').slice(1));
        const object = id === undefined ? undefined : objects.get(id);
        if (object === undefined) break;
        if (/\/Subtype\s*\/Image/.test(object.dict)) {
          out.images.push({
            widthPx: Number(/\/Width\s+(\d+)/.exec(object.dict)?.[1] ?? 0),
            heightPx: Number(/\/Height\s+(\d+)/.exec(object.dict)?.[1] ?? 0),
            ...boxOf(state.ctm, 0, 0, 1, 1),
          });
        } else if (/\/Subtype\s*\/Form/.test(object.dict) && depth < 8) {
          const matrix = /\/Matrix\s*\[([^\]]*)\]/.exec(object.dict)?.[1];
          const form =
            matrix === undefined ? IDENTITY : (matrix.trim().split(/\s+/).map(Number) as Matrix);
          drawContent(
            objects,
            object.stream?.toString('latin1') ?? '',
            object.dict,
            multiply(form, state.ctm),
            out,
            counter,
            depth + 1,
          );
        }
        break;
      }
      default:
        break;
    }
    operands = [];
  }
}

/**
 * The drawn items of each page. `order` is the index of the operator in the content stream (a
 * form XObject counts in its place). x and y are in points from the bottom left of the page.
 */
export function pdfPageItems(bytes: Uint8Array): PageItems[] {
  const objects = readObjects(bytes);
  return pageObjects(objects).map((page) => {
    const contentIds = /\/Contents\s*\[([^\]]*)\]/.exec(page.dict)?.[1] ?? '';
    const ids = [...contentIds.matchAll(/(\d+) 0 R/g)].map((item) => Number(item[1]));
    const single = refOf(page.dict, 'Contents');
    if (ids.length === 0 && single !== undefined) ids.push(single);
    const content = ids.map((id) => objects.get(id)?.stream?.toString('latin1') ?? '').join('\n');
    const out: PageItems = { texts: [], rects: [], images: [] };
    drawContent(objects, content, page.dict, IDENTITY, out, { order: 0 }, 0);
    return out;
  });
}

/** A watermark item: a text item whose 3 fill parts are from 0.75 to 0.95 (a light grey). */
export function isWatermark(item: PdfTextItem): boolean {
  return item.fill.every((part) => part >= 0.75 && part <= 0.95);
}

/** A text line: its baseline, its text and the place of each item in the text. */
export interface PdfTextLine {
  y: number;
  text: string;
  items: { item: PdfTextItem; at: number }[];
}

/**
 * The text lines of 1 page from top to bottom, without the items that `drop` selects. The items
 * with the same baseline (± 0.5 pt) are 1 line, from left to right. A gap of more than a quarter
 * of the font size between 2 items is 1 space; runs of spaces are 1 space.
 */
export function textLinesOf(
  items: readonly PdfTextItem[],
  drop?: (item: PdfTextItem) => boolean,
): PdfTextLine[] {
  const groups: { y: number; items: PdfTextItem[] }[] = [];
  for (const item of items) {
    if (drop?.(item) === true) continue;
    const group = groups.find((entry) => Math.abs(entry.y - item.y) < 0.5);
    if (group === undefined) groups.push({ y: item.y, items: [item] });
    else group.items.push(item);
  }
  return groups
    .sort((a, b) => b.y - a.y)
    .map((group) => {
      const sorted = group.items
        .map((item, index) => ({ item, index }))
        .sort((a, b) => a.item.x - b.item.x || a.index - b.index)
        .map((entry) => entry.item);
      let text = '';
      let end: number | undefined;
      const placed: { item: PdfTextItem; at: number }[] = [];
      for (const item of sorted) {
        const part = item.text.replace(/\s+/g, ' ');
        const gap = end === undefined ? 0 : item.x - end;
        if (text !== '' && !text.endsWith(' ') && gap > item.size / 4) text += ' ';
        const clean = text === '' || text.endsWith(' ') ? part.replace(/^ /, '') : part;
        placed.push({ item, at: text.length });
        text += clean;
        end = Math.max(end ?? item.x + item.width, item.x + item.width);
      }
      return { y: group.y, text: text.trimEnd(), items: placed };
    });
}

/** The text lines of 1 page from top to bottom, without the items that `drop` selects. */
export function pageTextLines(
  items: readonly PdfTextItem[],
  drop?: (item: PdfTextItem) => boolean,
): string[] {
  return textLinesOf(items, drop).map((line) => line.text);
}
