// R1-153: the text of a rule on the issue date names the certificate and the date, in both
// languages (the test drive `cert_test` of @prb/drives).
import { readFileSync } from 'node:fs';
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import { ruleText } from '../src/index.js';

const FILE = new URL('../../drives/test/fixtures/cert_test/v1.json', import.meta.url);

describe('TC-R1-153-12 the texts of the certificate rules', () => {
  const load = () => {
    const result = loadDriveConfigText(readFileSync(FILE, 'utf8'));
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.rules;
  };

  it('the EWS rule', () => {
    const text = ruleText(load(), 'ews_date');
    expect(text.en).toContain('Issue date of the EWS certificate is on or after 1 April 2026');
    expect(text.bn).toContain('EWS শংসাপত্র: প্রদানের তারিখ ১ এপ্রিল ২০২৬ বা তার পরে');
  });

  it('the OBC rule', () => {
    const text = ruleText(load(), 'obc_renewed_date');
    expect(text.en).toContain('Issue date of the OBC certificate is before 1 January 2026');
    expect(text.en).toContain(
      'Issue date of the Renewed OBC certificate is on or after 1 January 2026',
    );
    expect(text.bn).toContain('নবীকৃত ওবিসি শংসাপত্র: প্রদানের তারিখ ১ জানুয়ারি ২০২৬ বা তার পরে');
  });
});
