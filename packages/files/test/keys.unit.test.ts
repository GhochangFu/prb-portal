import { describe, expect, it } from 'vitest';
import { newObjectKey, newPrintKey, newUploadId } from '../src/keys.js';

describe('keys', () => {
  it('an upload ID is 26 characters of base32 in lower case', () => {
    const id = newUploadId();
    expect(id).toMatch(/^[a-z2-7]{26}$/);
    expect(newUploadId()).not.toBe(id);
  });

  it('the object key and the print key have the drive code and a new ID', () => {
    expect(newObjectKey('wbp_cons_2024')).toMatch(/^files\/wbp_cons_2024\/[a-z2-7]{26}$/);
    expect(newPrintKey('wbp_cons_2024')).toMatch(/^print\/wbp_cons_2024\/[a-z2-7]{26}$/);
    expect(newObjectKey('d')).not.toBe(newObjectKey('d'));
  });
});
