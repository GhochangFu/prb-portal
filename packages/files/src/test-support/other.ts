// Test files that are not pictures: SVG, HTML, ZIP and PDF. Each maker gives exactly n bytes.
import { createHash } from 'node:crypto';

const encoder = new TextEncoder();

/** The base64 of the SHA-256 of the bytes (the checksum of the link request). */
export function sha(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('base64');
}

// The head, then the fill at the end.
function filled(head: Uint8Array, n: number, fill: number): Uint8Array {
  if (n < head.length) throw new RangeError(`A file of ${String(n)} bytes is too small.`);
  const out = new Uint8Array(n).fill(fill);
  out.set(head);
  return out;
}

export function SVG(n: number): Uint8Array {
  const head = encoder.encode(
    '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>',
  );
  return filled(head, n, 0x20);
}

export function HTML(n: number): Uint8Array {
  return filled(encoder.encode('<html><script>alert(1)</script>'), n, 0x20);
}

export function ZIP(n: number): Uint8Array {
  return filled(Uint8Array.of(0x50, 0x4b, 0x03, 0x04), n, 0x00);
}

/** The PDF of n bytes with the trailer entry of a PDF with a password (16 bytes more). */
export function LOCKED_PDF(n: number): Uint8Array {
  const text = Buffer.from(PDF(n)).toString('latin1');
  return encoder.encode(text.replace('/Root 1 0 R', '/Root 1 0 R /Encrypt 6 0 R'));
}

const STREAM = 'BT /F1 12 Tf 20 100 Td (Test page) Tj ET';

/** A valid PDF of 1 page with a comment line before %%EOF. It ends with %%EOF. */
export function PDF(n: number): Uint8Array {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 200] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${String(STREAM.length)} >>\nstream\n${STREAM}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let text = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(text.length);
    text += `${String(i + 1)} 0 obj\n${body}\nendobj\n`;
  });
  const xref = text.length;
  text += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  for (const offset of offsets) text += `${String(offset).padStart(10, '0')} 00000 n \n`;
  text += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(xref)}\n`;
  // The comment line is "%", the fill and a new line; then "%%EOF" (5 bytes).
  const fill = n - text.length - 2 - 5;
  if (fill < 0) throw new RangeError(`A PDF of ${String(n)} bytes is too small.`);
  return encoder.encode(`${text}%${'x'.repeat(fill)}\n%%EOF`);
}
