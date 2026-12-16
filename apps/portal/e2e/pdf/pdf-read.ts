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
