import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  aadhaarText,
  applicationStateWord,
  CANDIDATE_ID,
  countCaption,
  fileLinkText,
  formatDate,
  formatMaskedMobile,
  formatMobile,
  formatTime,
  paymentStateWord,
  profileGroups,
  SEARCH_KINDS,
  SLOT,
  validateSearch,
  type ProfileGroupView,
} from '../lib/helpdesk-view.js';
import { HELPDESK_TEXT } from '../lib/messages.js';

// The ProfileView of H1 (the shape of buildProfileView of @prb/profile, Aadhaar 0124).
function viewOfH1(): Record<string, unknown> {
  const master = (code: string, nameEn: string) => ({ code, nameEn, nameBn: nameEn, active: true });
  return {
    version: 3,
    personal: {
      name: 'ANANYA MONDAL',
      dateOfBirth: '2003-08-14',
      fatherName: 'SUMAN MONDAL',
      motherName: 'RITA MONDAL',
      gender: 'female',
      category: 'general',
    },
    contact: { mobile: '9876543210', email: 'ananya.mondal@example.com' },
    aadhaar: { last4: '0124' },
    address: {
      permanent: {
        state: master('WB', 'West Bengal'),
        line: '1 Park Road',
        district: master('KOL', 'Kolkata'),
        districtName: null,
        subdivision: null,
        policeStation: null,
        policeStationName: null,
        postOffice: 'Park',
        pinCode: '700001',
        railwayStation: '',
      },
      communicationSameAsPermanent: true,
      communication: null,
    },
    education: [{ level: 'madhyamik', board: 'WBBSE', year: 2019, rollNumber: null }],
    languages: [{ language: 'bengali', ability: 'read_write' }],
    completeSections: ['personal', 'contact'],
  };
}

function allRows(
  groups: readonly ProfileGroupView[],
): { key: string; label: string; value: string }[] {
  return groups.flatMap((g) => [...g.rows, ...allRows(g.groups)]);
}

function findGroup(groups: readonly ProfileGroupView[], key: string): ProfileGroupView | undefined {
  for (const g of groups) {
    if (g.key === key) return g;
    const inner = findGroup(g.groups, key);
    if (inner !== undefined) return inner;
  }
  return undefined;
}

describe('helpdesk view functions of the console', () => {
  it('TC-R1-25-08 (console) the mobile and the Aadhaar texts', () => {
    expect(formatMaskedMobile('98XXXXX210')).toBe('+91 98XXX XX210');
    expect(formatMobile('9876543210')).toBe('+91 98765 43210');
    expect(aadhaarText({ last4: '0124' })).toBe('XXXX XXXX 0124');
    expect(aadhaarText({ unreadable: true })).toBe('Cannot be read');
    expect(aadhaarText(null)).toBe('Not given');
    // A value that is not the shape of the view gives no digit.
    expect(aadhaarText({ last4: 5 })).toBe('Not given');
    expect(aadhaarText('234567890124')).toBe('Not given');
    // A text that is not a mobile number shows as it is.
    expect(formatMobile('abc')).toBe('abc');
    expect(formatMaskedMobile('abc')).toBe('abc');
  });

  it('TC-R1-25-12 validateSearch', () => {
    const msg = (kind: string, value: string, dateOfBirth = '') => {
      const result = validateSearch({ kind, value, dateOfBirth });
      return result.ok ? null : result.errors;
    };
    const one = (field: string, message: string) => [{ field, message }];
    expect(msg('mobile', '98765')).toEqual(
      one('helpdesk-value', 'Enter the full mobile number of 10 digits.'),
    );
    expect(msg('application_no', 'KS26')).toEqual(
      one('helpdesk-value', 'Enter the full application number, for example KS260000001.'),
    );
    expect(msg('registration_no', 'WBPRB26')).toEqual(
      one('helpdesk-value', 'Enter the full registration number, for example WBPRB26R0000001.'),
    );
    expect(msg('email', 'ananya')).toEqual(one('helpdesk-value', 'Enter a full e-mail address.'));
    expect(msg('name_dob', 'ANANYA MONDAL')).toEqual(
      one('helpdesk-dob', 'Enter the date of birth for a name search.'),
    );
    expect(msg('name_dob', 'ANANYA MONDAL', '2003-02-29')).toEqual(
      one('helpdesk-dob', 'Enter a real date of birth.'),
    );
    expect(msg('name_dob', 'A', '2003-08-14')).toEqual(
      one('helpdesk-value', 'Enter the name of the candidate, at least 2 letters.'),
    );
    expect(msg('name_dob', 'আ'.repeat(101), '2003-08-14')).toEqual(
      one('helpdesk-value', 'Enter the name with 100 characters or fewer.'),
    );
    expect(msg('mobile', '')).toEqual(one('helpdesk-value', 'Enter a search text.'));
    expect(msg('mobile', '   ')).toEqual(one('helpdesk-value', 'Enter a search text.'));
    // Both fields wrong: 2 errors in the order of the fields.
    expect(msg('name_dob', 'A', '')?.map((e) => e.field)).toEqual([
      'helpdesk-value',
      'helpdesk-dob',
    ]);
    // A kind that is not in the list.
    expect(msg('aadhaar', '234567890124')?.[0]?.field).toBe('helpdesk-kind');
    expect(msg('MOBILE', '9876543210')?.[0]?.field).toBe('helpdesk-kind');

    // (j) no error; the date of birth is not sent.
    expect(
      validateSearch({ kind: 'mobile', value: '98765 43210', dateOfBirth: '2003-08-14' }),
    ).toEqual({
      ok: true,
      body: { kind: 'mobile', value: '9876543210' },
    });
    // The other kinds: the normal form of the API.
    expect(
      validateSearch({ kind: 'application_no', value: ' ks26000001 ', dateOfBirth: '' }),
    ).toEqual({
      ok: true,
      body: { kind: 'application_no', value: 'KS26000001' },
    });
    expect(validateSearch({ kind: 'mobile', value: '+91 98765-43210', dateOfBirth: '' })).toEqual({
      ok: true,
      body: { kind: 'mobile', value: '9876543210' },
    });
    expect(validateSearch({ kind: 'mobile', value: '09876543210', dateOfBirth: '' }).ok).toBe(true);
    expect(
      validateSearch({ kind: 'email', value: ' Ananya.Mondal@Example.com ', dateOfBirth: '' }),
    ).toEqual({
      ok: true,
      body: { kind: 'email', value: 'ananya.mondal@example.com' },
    });
    expect(validateSearch({ kind: 'email', value: 'a b@x.in', dateOfBirth: '' }).ok).toBe(false);
    expect(validateSearch({ kind: 'email', value: 'a@@x.in', dateOfBirth: '' }).ok).toBe(false);
    expect(
      validateSearch({ kind: 'registration_no', value: 'wbprb26r0000001', dateOfBirth: '' }),
    ).toEqual({
      ok: true,
      body: { kind: 'registration_no', value: 'WBPRB26R0000001' },
    });
    // An application number with a non-ASCII letter is refused (no upper-case folding of it).
    expect(
      validateSearch({ kind: 'application_no', value: 'ĸS26000001', dateOfBirth: '' }).ok,
    ).toBe(false);
    // name_dob: the date goes with the NFC name.
    expect(
      validateSearch({ kind: 'name_dob', value: ' ANANYA MONDAL ', dateOfBirth: '2003-08-14' }),
    ).toEqual({
      ok: true,
      body: { kind: 'name_dob', value: 'ANANYA MONDAL', dateOfBirth: '2003-08-14' },
    });
    expect(
      validateSearch({ kind: 'name_dob', value: 'ANANYA\u0000', dateOfBirth: '2003-08-14' }),
    ).toEqual({
      ok: false,
      errors: [{ field: 'helpdesk-value', message: HELPDESK_TEXT.nameInvalid }],
    });
    expect(SEARCH_KINDS).toEqual([
      'application_no',
      'registration_no',
      'mobile',
      'email',
      'name_dob',
    ]);
  });

  it('TC-R1-25-13 times, states and file texts', () => {
    expect(formatTime('2026-12-15T18:29:00.000Z')).toBe('15 Dec 2026, 23:59 IST');
    expect(formatTime('2026-12-15T18:30:00.000Z')).toBe('16 Dec 2026, 00:00 IST');
    expect(formatTime(null)).toBe('Not given');
    expect(formatDate('2003-08-14')).toBe('14 Aug 2003');

    expect(['draft', 'submitted', 'x'].map(applicationStateWord)).toEqual([
      'Draft',
      'Submitted',
      'x',
    ]);
    expect(applicationStateWord(null)).toBe('Not given');
    expect(['not_required', 'pending', 'paid', null, 'y'].map(paymentStateWord)).toEqual([
      'Not required',
      'Pending',
      'Paid',
      'Not given',
      'y',
    ]);

    expect(fileLinkText({ slot: 'photo', label: { en: 'Photograph' } })).toBe('Open the photo');
    expect(fileLinkText({ slot: 'signature', label: { en: 'Signature' } })).toBe(
      'Open the signature',
    );
    expect(
      fileLinkText({ slot: 'document.madhyamik_admit', label: { en: 'Madhyamik admit card' } }),
    ).toBe('Download Madhyamik admit card');
    expect(fileLinkText({ slot: 'document.madhyamik_admit', label: null })).toBe(
      'Download madhyamik_admit',
    );

    expect(countCaption(1)).toBe('1 candidate found');
    expect(countCaption(7)).toBe('7 candidates found');
  });

  it('TC-R1-25-13 the slot rule follows parseSlot of @prb/application', () => {
    // The console does not import @prb/application (a browser bundle): the rule is read from it.
    const source = readFileSync(
      fileURLToPath(new URL('../../../packages/application/src/uploads.ts', import.meta.url)),
      'utf8',
    );
    const id = /const DOCUMENT_ID = (\/.*\/);/.exec(source)?.[1];
    expect(id).toBeDefined();
    expect(source).toContain("const DOCUMENT_PREFIX = 'document.';");
    expect(SLOT.source).toBe(`^(?:photo|signature|document\\.(?:${(id ?? '').slice(2, -2)}))$`);
    for (const ok of [
      'photo',
      'signature',
      'document.madhyamik_admit',
      'document.Caste',
      'document.a',
    ]) {
      expect(SLOT.test(ok), ok).toBe(true);
    }
    for (const bad of [
      'Photo',
      'video',
      'document.',
      'document.1a',
      'document._a',
      'document.a-b',
      `document.a${'b'.repeat(64)}`,
      'document.a\n',
      '',
    ]) {
      expect(SLOT.test(bad), bad).toBe(false);
    }
    expect(SLOT.test(`document.a${'b'.repeat(63)}`)).toBe(true);
  });

  it('TC-R1-25-12 the candidate id rule (P5)', () => {
    expect(CANDIDATE_ID.test('0192f4a0-7c5e-7b3a-9d41-3f6c8e2a1b50')).toBe(true);
    expect(CANDIDATE_ID.test('00000000-0000-0000-0000-000000000000')).toBe(false);
    expect(CANDIDATE_ID.test('0192f4a0-7c5e-7b3a-9d41-3f6c8e2a1b5')).toBe(false);
  });

  it('TC-R1-25-14 profileGroups keeps each key', () => {
    const view = viewOfH1();
    const groups = profileGroups(view);
    const rows = allRows(groups);
    const byKey = new Map(rows.map((r) => [r.key, r]));

    // 1 row for each scalar leaf of the view, no key twice.
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(byKey.get('personal.name')).toMatchObject({ label: 'Name', value: 'ANANYA MONDAL' });
    expect(byKey.get('personal.dateOfBirth')).toMatchObject({
      label: 'Date of birth',
      value: '14 Aug 2003',
    });
    expect(byKey.get('personal.fatherName')).toMatchObject({
      label: "Father's name",
      value: 'SUMAN MONDAL',
    });
    expect(byKey.get('personal.motherName')?.label).toBe("Mother's name");
    expect(byKey.get('contact.mobile')).toMatchObject({
      label: 'Mobile',
      value: '+91 98765 43210',
    });
    expect(byKey.get('contact.email')?.value).toBe('ananya.mondal@example.com');
    expect(byKey.get('aadhaar')).toMatchObject({
      label: 'Aadhaar number',
      value: 'XXXX XXXX 0124',
    });
    expect(byKey.get('version')?.value).toBe('3');
    expect(byKey.get('completeSections')?.value).toBe('personal, contact');
    expect(byKey.get('address.permanent.pinCode')?.value).toBe('700001');
    expect(byKey.get('address.permanent.districtName')?.value).toBe('Not given');
    expect(byKey.get('address.communicationSameAsPermanent')?.value).toBe('Yes');
    expect(byKey.get('address.communication')?.value).toBe('Not given');
    expect(byKey.get('address.permanent.state.nameEn')?.value).toBe('West Bengal');
    expect(byKey.get('education.0.board')?.value).toBe('WBBSE');
    expect(byKey.get('education.0.rollNumber')?.value).toBe('Not given');
    expect(byKey.get('languages.0.ability')?.value).toBe('read_write');
    expect(findGroup(groups, 'education')?.title).toBe('Education');
    expect(findGroup(groups, 'personal')?.title).toBe('Personal details');

    // A key that the function does not know.
    const more = viewOfH1();
    (more['personal'] as Record<string, unknown>)['maritalStatus'] = 'unmarried';
    more['extra'] = { religion: 'x' };
    const moreGroups = profileGroups(more);
    const moreRows = allRows(moreGroups);
    expect(moreRows.find((r) => r.key === 'personal.maritalStatus')).toMatchObject({
      label: 'maritalStatus',
      value: 'unmarried',
    });
    const extra = findGroup(moreGroups, 'extra');
    expect(extra?.title).toBe('extra');
    expect(extra?.rows).toEqual([{ key: 'extra.religion', label: 'religion', value: 'x' }]);
    // No key is dropped: the first view gives the same rows in the second.
    for (const row of rows) expect(moreRows.map((r) => r.key)).toContain(row.key);

    // A value stays text (never HTML). A key named like an Object member is a normal key.
    const html = profileGroups({ extra: { note: '<b>x</b>', constructor: 'c', __proto__x: 1 } });
    expect(allRows(html).find((r) => r.key === 'extra.note')?.value).toBe('<b>x</b>');
    expect(allRows(html).find((r) => r.key === 'extra.constructor')).toMatchObject({
      label: 'constructor',
      value: 'c',
    });
    // A top-level scalar of an unknown key shows.
    expect(allRows(profileGroups({ newKey: 5 })).map((r) => r.label)).toEqual(['newKey']);
    // Not an object: no group.
    expect(profileGroups(null)).toEqual([]);
    expect(profileGroups('x')).toEqual([]);
    expect(profileGroups([1])).toEqual([]);
  });

  it('TC-R1-25-14 the title text and the Aadhaar number is only the last 4', () => {
    expect(HELPDESK_TEXT.title).toBe('Helpdesk search – WBPRB Admin Console');
    const text = JSON.stringify(profileGroups(viewOfH1()));
    expect(text).not.toContain('234567890124');
  });

  it('TC-R1-25-12 the input rules follow search-input.ts of the API', () => {
    const api = readFileSync(
      fileURLToPath(new URL('../../api/src/helpdesk/search-input.ts', import.meta.url)),
      'utf8',
    );
    const view = readFileSync(
      fileURLToPath(new URL('../lib/helpdesk-view.ts', import.meta.url)),
      'utf8',
    );
    // The value of `const <name> = <value>;` (the value can start on the next line).
    const valueOf = (text: string, name: string): string | undefined => {
      const head = `const ${name} =`;
      const at = text.indexOf(head);
      if (at === -1) return undefined;
      const rest = text.slice(at + head.length).trimStart();
      const line = rest.slice(0, rest.indexOf('\n') === -1 ? undefined : rest.indexOf('\n'));
      return line.endsWith(';') ? line.slice(0, -1) : undefined;
    };
    const rule = (text: string, name: string) => {
      const value = valueOf(text, name);
      return value !== undefined && /^\/.*\/[a-z]*$/.test(value) ? value : undefined;
    };
    for (const name of [
      'ASCII_ONLY',
      'APPLICATION_NO',
      'MOBILE',
      'CONTROL',
      'EMAIL_BAD',
      'LETTER',
      'DATE',
    ]) {
      expect(rule(api, name), name).toBeDefined();
      expect(rule(view, name), name).toBe(rule(api, name));
    }
    const limit = (text: string, name: string) => {
      const value = valueOf(text, name);
      return value !== undefined && /^\d+$/.test(value) ? value : undefined;
    };
    for (const name of ['EMAIL_MIN', 'EMAIL_MAX', 'NAME_MAX']) {
      expect(limit(api, name), name).toBeDefined();
      expect(limit(view, name), name).toBe(limit(api, name));
    }
    expect(limit(view, 'NAME_MIN_LETTERS')).toBe(limit(api, 'NAME_MIN_LETTERS'));
    // The registration number rule is that of @prb/accounts.
    const accounts = readFileSync(
      fileURLToPath(
        new URL('../../../packages/accounts/src/registration-number.ts', import.meta.url),
      ),
      'utf8',
    );
    expect(rule(view, 'REGISTRATION_NO')).toBe(
      /REGISTRATION_NO_PATTERN = (\/.*\/);/.exec(accounts)?.[1],
    );
  });
});
