// R1-153: the text of a rule on the issue date names the certificate and the date, in both
// languages (the test drive `cert_test` of @prb/drives).
import { readFileSync } from 'node:fs';
import { loadDriveConfigText } from '@prb/drives';
import { describe, expect, it } from 'vitest';
import {
  parsePublicAdvertisementsResponse,
  publicAdvertisementOf,
  ruleText,
} from '../src/index.js';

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

describe('TC-R1-153-91 the advertisement of a drive with certificate details', () => {
  const load = () => {
    const result = loadDriveConfigText(readFileSync(FILE, 'utf8'));
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result;
  };
  const { advertisement, leftOut } = publicAdvertisementOf(load().facts, load().rules, null);

  it('has each document in the order of the file, with its condition and its caption', () => {
    const { documents } = load().rules;
    expect(advertisement.documents.map((one) => one.label)).toEqual(
      documents.map((one) => one.label),
    );
    const of = (label: string) => advertisement.documents.find((one) => one.label.en === label);
    expect(of('Renewed OBC certificate')?.when?.en).toBe(
      'Category is OBC and Issue date of the OBC certificate is before 1 January 2026',
    );
    expect(of('Driving licence')?.when?.en).toBe('Do you have a driving licence? is Yes');
    const ews = documents.find((one) => one.id === 'ews_certificate');
    expect(ews?.caption).toBeDefined();
    expect(advertisement.documents.map((one) => one.caption)).toEqual(
      documents.map((one) => one.caption),
    );
    expect(Object.keys(of('SC certificate') ?? {})).toEqual(['label', 'when', 'file']);
  });

  it('has the rules on the issue dates as full sentences, and none is left out', () => {
    expect(leftOut).toEqual([]);
    expect(advertisement.moreRules).toBe(false);
    expect(advertisement.rules.map((one) => one.en)).toEqual([
      'If Category is OBC and Issue date of the OBC certificate is before 1 January 2026, then Issue date of the Renewed OBC certificate is on or after 1 January 2026',
      'If Economically weaker section is Yes, then Issue date of the EWS certificate is on or after 1 April 2026',
      'The issue date of a certificate cannot be in the future',
    ]);
    for (const { en, bn } of advertisement.rules) {
      expect(`${en}${bn}`).not.toMatch(/_|undefined|\{|\}/);
      expect(bn).not.toBe('');
    }
  });

  it('the portal keeps the caption of the answer', () => {
    const answer = { now: '2026-06-01T00:00:00.000Z', advertisements: [advertisement] };
    const read = parsePublicAdvertisementsResponse(JSON.parse(JSON.stringify(answer)));
    expect(read?.advertisements[0]?.documents).toEqual(advertisement.documents);
  });
});
