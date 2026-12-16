// The language of the documents and the messages of an application (R1-17 item gate, nit R4): 1
// function of rows.ts reads it from the declaration for the PDF job and the confirmation job.
import { describe, expect, it } from 'vitest';
import { languageOf } from '../src/jobs/rows.js';

describe('languageOf', () => {
  it('TC-R1-17-48 the language of the declaration, en or bn, else en', () => {
    expect(languageOf({ language: 'en' })).toBe('en');
    expect(languageOf({ language: 'bn', set: 'standard', itemIds: [] })).toBe('bn');
    for (const declaration of [
      null,
      undefined,
      'bn',
      [],
      {},
      { language: 'hi' },
      { language: 'BN' },
      { language: null },
    ]) {
      expect(languageOf(declaration), JSON.stringify(declaration)).toBe('en');
    }
  });
});
