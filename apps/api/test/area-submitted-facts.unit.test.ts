// R1-87: the profile facts of a submitted application come from its stored snapshot: the master
// codes of the permanent district and subdivision (the active flag of the row is not read).
import { describe, expect, it } from 'vitest';
import type { ProfileSnapshot } from '../src/drives/profile-input.js';
import { parseSnapshot, snapshotFactsOf } from '../src/application/snapshot.js';

function master(code: string, nameEn: string, active = true) {
  return { code, nameEn, nameBn: nameEn, active };
}

function snapshotWith(address: unknown): ProfileSnapshot {
  const snapshot = parseSnapshot({
    profileVersion: 3,
    personal: {
      name: 'TEST NAME',
      dateOfBirth: '2000-06-15',
      fatherName: null,
      motherName: null,
      gender: 'male',
      category: 'UR',
    },
    contact: { mobile: '9876500000', email: 'test@example.test' },
    address,
    education: [],
    languages: [],
  });
  if (snapshot === null) throw new Error('the snapshot does not parse');
  return snapshot;
}

function permanent(fields: Record<string, unknown>) {
  return {
    permanent: {
      state: master('IN-WB', 'West Bengal'),
      line: '1 Test Road',
      district: null,
      districtName: null,
      subdivision: null,
      policeStation: null,
      policeStationName: null,
      postOffice: 'Test',
      pinCode: '700001',
      railwayStation: 'Test',
      ...fields,
    },
    communicationSameAsPermanent: true,
    communication: null,
  };
}

describe('R1-87 snapshotFactsOf', () => {
  it('TC-R1-87-10 (snapshot) an inactive subdivision row still gives its code', () => {
    const facts = snapshotFactsOf(
      snapshotWith(
        permanent({
          district: master('8', 'Darjeeling'),
          subdivision: master('55', 'Darjeeling', false),
          policeStation: master('427', 'Sadar'),
        }),
      ),
    );
    expect(facts).toStrictEqual({
      dateOfBirth: '2000-06-15',
      gender: 'male',
      category: 'UR',
      permanentStateCode: 'IN-WB',
      permanentDistrictCode: '8',
      permanentSubdivisionCode: '55',
    });
  });

  it('R1-87 P2 a snapshot with no address gives null', () => {
    expect(snapshotFactsOf(snapshotWith(null))).toBeNull();
  });

  it('R1-87 P2 a snapshot of another state gives 2 null codes', () => {
    const facts = snapshotFactsOf(
      snapshotWith(
        permanent({
          state: master('IN-AS', 'Assam'),
          districtName: 'Darjeeling',
          policeStationName: 'Darjeeling',
        }),
      ),
    );
    expect(facts?.permanentStateCode).toBe('IN-AS');
    expect(facts?.permanentDistrictCode).toBeNull();
    expect(facts?.permanentSubdivisionCode).toBeNull();
  });
});
