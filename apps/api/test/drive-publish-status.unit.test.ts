// R1-90, owner answer Q4 (b) of #122: the prepare and the approval of the publish refuse a version
// that does not fit page 2 of the legacy application PDF. The API gives 422 legacy_layout_overflow.
import { describe, expect, it } from 'vitest';
import { coded } from '../src/drive-publish/drive-publish.service.js';

describe('the HTTP error of a publish refusal', () => {
  it('TC-R1-90-18 (api) legacy_layout_overflow gives 422', () => {
    const error = coded('legacy_layout_overflow');
    expect(error.getStatus()).toBe(422);
    expect(error.code).toBe('legacy_layout_overflow');
  });
});
