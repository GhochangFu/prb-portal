// The files that the invented candidate uploads (R1-144): a drawn face, a drawn signature and an
// empty document. Nothing here comes from a real person.
import type { Page } from '@playwright/test';

export interface Paper {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

function drawFace(): string {
  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1160;
  const pen = canvas.getContext('2d');
  if (pen === null) throw new Error('no canvas');
  const shape = (colour: string, draw: () => void): void => {
    pen.fillStyle = colour;
    pen.beginPath();
    draw();
    pen.fill();
  };
  const oval = (x: number, y: number, w: number, h: number): void => {
    pen.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  };
  shape('#dfe7ee', () => {
    pen.rect(0, 0, 900, 1160);
  });
  shape('#2b2523', () => {
    oval(450, 420, 232, 270);
  });
  shape('#35507a', () => {
    oval(450, 1190, 400, 330);
  });
  shape('#b9825c', () => {
    pen.rect(370, 640, 160, 220);
  });
  shape('#c58f68', () => {
    oval(450, 490, 196, 246);
  });
  shape('#2b2523', () => {
    pen.ellipse(450, 330, 205, 120, 0, Math.PI, Math.PI * 2);
  });
  for (const x of [375, 525]) {
    shape('#ffffff', () => {
      oval(x, 480, 30, 17);
    });
    shape('#2b2523', () => {
      oval(x, 480, 14, 15);
    });
    shape('#2b2523', () => {
      pen.rect(x - 38, 432, 76, 11);
    });
  }
  shape('#a8714d', () => {
    oval(450, 560, 20, 13);
  });
  shape('#94483f', () => {
    oval(450, 632, 56, 14);
  });
  // The small grain of a photograph: a flat drawing gives a file that is smaller than the limit.
  const pixels = pen.getImageData(0, 0, 900, 1160);
  let seed = 7;
  for (let y = 0; y < 1160; y += 1) {
    for (let x = 0; x < 900; x += 1) {
      if (x % 6 === 0) seed = (seed * 16807) % 2147483647;
      const change = (seed % 25) - 12;
      const at = (y * 900 + x) * 4;
      for (let part = 0; part < 3; part += 1) {
        pixels.data[at + part] = (pixels.data[at + part] ?? 0) + change;
      }
    }
  }
  pen.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.95);
}

function drawSignature(name: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 420;
  const pen = canvas.getContext('2d');
  if (pen === null) throw new Error('no canvas');
  pen.fillStyle = '#fbfaf6';
  pen.fillRect(0, 0, 1200, 420);
  pen.translate(600, 220);
  pen.rotate(-0.05);
  pen.fillStyle = '#1b2a57';
  pen.textAlign = 'center';
  let size = 170;
  do {
    size -= 6;
    pen.font = `italic ${String(size)}px "Brush Script MT", "Segoe Script", cursive, serif`;
  } while (pen.measureText(name).width > 980 && size > 40);
  pen.fillText(name, 0, 40);
  pen.strokeStyle = '#1b2a57';
  pen.lineWidth = 7;
  pen.lineCap = 'round';
  pen.beginPath();
  pen.moveTo(-430, 95);
  pen.bezierCurveTo(-150, 60, 150, 135, 440, 70);
  pen.stroke();
  const pixels = pen.getImageData(0, 0, 1200, 420);
  let seed = 11;
  for (let at = 0; at < pixels.data.length; at += 4) {
    if (at % 16 === 0) seed = (seed * 16807) % 2147483647;
    const change = (seed % 17) - 8;
    for (let part = 0; part < 3; part += 1) {
      pixels.data[at + part] = (pixels.data[at + part] ?? 0) + change;
    }
  }
  pen.putImageData(pixels, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.95);
}

function paperOf(name: string, url: string): Paper {
  const bytes = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
  return { name, mimeType: 'image/jpeg', buffer: bytes };
}

export async function photoPaper(darkroom: Page): Promise<Paper> {
  return paperOf('photograph.jpg', await darkroom.evaluate(drawFace));
}

export async function signaturePaper(darkroom: Page, name: string): Promise<Paper> {
  return paperOf('signature.jpg', await darkroom.evaluate(drawSignature, name));
}

/** A PDF of 1 empty page with at least `minBytes` bytes. */
export function pdfPaper(minBytes: number): Paper {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>',
  ];
  let text = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => {
    const at = text.length;
    text += `${String(index + 1)} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  // A comment makes the file as large as the drive needs.
  text += `%${'-'.repeat(Math.max(0, minBytes + 64 - text.length))}\n`;
  const start = text.length;
  text += `xref\n0 ${String(objects.length + 1)}\n0000000000 65535 f \n`;
  text += offsets.map((at) => `${String(at).padStart(10, '0')} 00000 n \n`).join('');
  text += `trailer\n<< /Size ${String(objects.length + 1)} /Root 1 0 R >>\nstartxref\n${String(start)}\n%%EOF\n`;
  return { name: 'document.pdf', mimeType: 'application/pdf', buffer: Buffer.from(text, 'latin1') };
}
