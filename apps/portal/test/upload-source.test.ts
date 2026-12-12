// The check of the chosen file in the browser, before any request.
import { describe, expect, it } from 'vitest';
import {
  checkDocumentSource,
  checkImageSource,
  SOURCE_MAX_BYTES,
} from '../components/apply/upload/source.js';

const KB = 1024;
const PHOTO = {
  contentTypes: ['image/jpeg'],
  minBytes: 10 * KB,
  maxBytes: 50 * KB,
  widthPx: 138,
  heightPx: 177,
};
const DOC = {
  contentTypes: ['application/pdf'],
  minBytes: 100 * KB,
  maxBytes: 300 * KB,
  widthPx: null,
  heightPx: null,
};

function image(type: string, widthPx: number, heightPx: number, sizeBytes = 200 * KB) {
  return { type, sizeBytes, widthPx, heightPx };
}

describe('the source check', () => {
  it('TC-R1-15-58 a photo source: JPEG and PNG of the pixel size are accepted', () => {
    expect(checkImageSource(PHOTO, image('image/jpeg', 1000, 1000))).toBeNull();
    expect(checkImageSource(PHOTO, image('image/png', 138, 177))).toBeNull();
  });

  it('TC-R1-15-58 each other source gives the code of the browser text', () => {
    expect(checkImageSource(PHOTO, image('image/png', 137, 177))).toBe('source_small');
    expect(checkImageSource(PHOTO, image('image/png', 138, 176))).toBe('source_small');
    expect(checkImageSource(PHOTO, image('image/gif', 1000, 1000))).toBe('source_type');
    expect(checkImageSource(PHOTO, image('', 1000, 1000))).toBe('source_type');
    expect(checkImageSource(PHOTO, image('image/jpeg', 1000, 1000, SOURCE_MAX_BYTES))).toBeNull();
    expect(checkImageSource(PHOTO, image('image/jpeg', 1000, 1000, SOURCE_MAX_BYTES + 1))).toBe(
      'source_large',
    );
  });

  it('TC-R1-15-58 limits with no pixel size accept each size', () => {
    const open = { ...PHOTO, widthPx: null, heightPx: null };
    expect(checkImageSource(open, image('image/png', 1, 1))).toBeNull();
  });

  it('TC-R1-15-58 a document: the type and the size of the limits', () => {
    const pdf = (sizeBytes: number) => ({ type: 'application/pdf', sizeBytes });
    expect(checkDocumentSource(DOC, pdf(99 * KB))).toBe('too_small');
    expect(checkDocumentSource(DOC, pdf(100 * KB))).toBeNull();
    expect(checkDocumentSource(DOC, pdf(300 * KB))).toBeNull();
    expect(checkDocumentSource(DOC, pdf(301 * KB))).toBe('too_large');
    expect(checkDocumentSource(DOC, { type: 'image/png', sizeBytes: 200 * KB })).toBe(
      'source_type',
    );
  });
});
