// R1-153 part 3: the record of a draft PDF and its digest. The server ties the confirmation of the
// candidate to this digest.
import { describe, expect, it } from 'vitest';
import {
  draftPdfDigestOf,
  parseDraftPdfBody,
  parseDraftPdfConfirmBody,
  type DraftPdfSource,
} from '../src/index.js';

const MASTER = { code: 'IN-WB', nameEn: 'West Bengal', nameBn: 'পশ্চিমবঙ্গ', active: true };

function source(): DraftPdfSource {
  return {
    format: 1,
    configVersion: 1,
    columns: {
      dob: '1995-06-15',
      gender: 'F',
      caste: 'O',
      domicileState: 'IN-WB',
      post: null,
      postPreferences: null,
      isExServiceman: false,
      isCivicVolunteer: false,
      isHomeGuard: false,
      isMsp: false,
      isSports: false,
      fee: '0.00',
      extraFields: { obc_no: 'TESTNO/1', obc_date: '2026-02-01' },
    },
    profile: {
      personal: {
        name: 'ANANYA MONDAL',
        dateOfBirth: '1995-06-15',
        fatherName: 'SUBHAS MONDAL',
        motherName: null,
        gender: 'female',
        category: 'OBC',
        maritalStatus: null,
        husbandName: null,
        religion: null,
        religionOther: null,
        community: null,
        obcCommunity: null,
      },
      contact: { mobile: '9876610001', email: 'candidate@example.test' },
      address: {
        permanent: {
          state: MASTER,
          line: 'Test Lane 1',
          district: null,
          districtName: null,
          subdivision: null,
          policeStation: null,
          policeStationName: null,
          postOffice: 'Test PO',
          pinCode: '700001',
          railwayStation: 'Test',
        },
        communicationSameAsPermanent: true,
        communication: null,
      },
      education: [],
      languages: [{ language: 'bengali', ability: 'read_write_speak' }],
    },
    place: 'Kolkata',
    language: 'en',
    declarations: {},
    paymentState: 'not_required',
    files: [
      { slot: 'photo', sha256: 'A' },
      { slot: 'signature', sha256: 'B' },
    ],
  };
}

const changed = (change: (value: DraftPdfSource) => void): string => {
  const value = structuredClone(source());
  change(value);
  return draftPdfDigestOf(value);
};

describe('R1-153 the digest of a draft PDF', () => {
  it('TC-R1-153-61 each change of the content gives another digest', () => {
    const digest = draftPdfDigestOf(source());
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    const changes: Record<string, (value: DraftPdfSource) => void> = {
      answer: (v) => (v.columns.gender = 'M'),
      detail: (v) => (v.columns.extraFields.obc_no = 'TESTNO/2'),
      file: (v) => (v.files = [{ slot: 'photo', sha256: 'C' }, ...v.files.slice(1)]),
      newFile: (v) => (v.files = [...v.files, { slot: 'document.obc', sha256: 'D' }]),
      declaration: (v) =>
        (v.declarations = { photo: { textVersion: 1, lang: 'en', tickedAt: 'x' } } as never),
      profile: (v) => (v.profile.personal.fatherName = 'SUBHASH MONDAL'),
      marks: (v) =>
        (v.profile.education = [
          { level: 'madhyamik', board: 'B', year: 2011, rollNumber: null, marks: 60, grade: null },
        ]),
      place: (v) => (v.place = 'Howrah'),
      language: (v) => (v.language = 'bn'),
      version: (v) => (v.configVersion = 2),
      payment: (v) => (v.paymentState = 'pending'),
    };
    const digests = Object.entries(changes).map(([name, change]) => {
      const next = changed(change);
      expect(next, name).not.toBe(digest);
      return next;
    });
    expect(new Set(digests).size).toBe(digests.length);
  });

  it('TC-R1-153-61 the order of the keys and files, and the active flag of a master, change nothing', () => {
    const digest = draftPdfDigestOf(source());
    expect(changed((v) => (v.files = [...v.files].reverse()))).toBe(digest);
    expect(
      changed((v) => {
        v.columns.extraFields = { obc_date: '2026-02-01', obc_no: 'TESTNO/1' };
        if (v.profile.address !== null) {
          v.profile.address.permanent.state = { ...MASTER, active: false };
        }
      }),
    ).toBe(digest);
  });

  it('TC-R1-153-61 the bodies of the routes are strict', () => {
    expect(parseDraftPdfBody({ version: 3, place: 'Kolkata', language: 'bn' })).toEqual({
      version: 3,
      place: 'Kolkata',
      language: 'bn',
    });
    expect(parseDraftPdfBody({ version: 3 })).toEqual({
      version: 3,
      place: undefined,
      language: 'en',
    });
    for (const body of [
      null,
      [],
      {},
      { version: 0 },
      { version: '3' },
      { version: 3, place: 1 },
      { version: 3, language: 'fr' },
      { version: 3, accountId: 'x' },
    ]) {
      expect(parseDraftPdfBody(body), JSON.stringify(body)).toBeNull();
    }
    expect(parseDraftPdfConfirmBody({ kind: 'pdf' })).toEqual({ kind: 'pdf' });
    expect(parseDraftPdfConfirmBody({ kind: 'preview' })).toEqual({ kind: 'preview' });
    for (const body of [null, {}, { kind: 'x' }, { kind: 'pdf', more: 1 }]) {
      expect(parseDraftPdfConfirmBody(body), JSON.stringify(body)).toBeNull();
    }
  });
});
