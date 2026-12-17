// A lone surrogate in a text field of the profile (R1-12, owner review 2026-12-09): the body is a
// raw JSON text with the escape as written (for example the 6 characters \ud800). Such a field
// gives 422 with a field code (or 400 for a code, 422 aadhaar_invalid for the Aadhaar number),
// never 500, and no stored text gets U+FFFD. A valid pair (U+1F600) is stored byte for byte.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { P1, eventsOf, expectError } from './account-world.js';
import {
  ADDR1,
  ADDR3,
  EDU1,
  PERS1,
  expectFieldErrors,
  expectNoChange,
  useProfileWorld,
  type ProfileSection,
} from './profile-world.js';

const world = useProfileWorld();

// The marker text in the valid body that the escape replaces.
const MARK = 'SURROGATE-MARK';
const JSON_TYPE = { 'Content-Type': 'application/json' };

// The JSON text of the body with the marker (in a string) replaced by the escape text.
function rawBody(body: unknown, escape: string): string {
  const text = JSON.stringify(body);
  expect(text.split(MARK)).toHaveLength(2);
  return text.replace(MARK, escape);
}

describe('a lone surrogate in a text field', () => {
  it('TC-R1-12-89 a lone surrogate in a text field gives 422, not 500', async () => {
    const w = world();
    const a1 = await w.seedA1();
    const c = await w.c();
    const k1 = await w.login(c, '9876500001', P1);
    const steps: [ProfileSection, Record<string, unknown>][] = [
      ['personal', { ...PERS1 }],
      [
        'address',
        {
          permanent: ADDR1,
          confirmPermanentStateCode: ADDR1.stateCode,
          communicationSameAsPermanent: true,
          communication: null,
        },
      ],
      ['education', { items: EDU1 }],
    ];
    for (const [index, [section, body]] of steps.entries()) {
      expect((await w.put(section, k1, { version: index, ...body })).status).toBe(200);
    }
    const version = 3;
    const answers: request.Response[] = [];
    const send = async (
      section: ProfileSection,
      body: unknown,
      escape: string,
    ): Promise<request.Response> => {
      const res = await w.put(section, k1, rawBody(body, escape), { headers: JSON_TYPE });
      answers.push(res);
      return res;
    };
    const address = (permanent: Record<string, unknown>): Record<string, unknown> => ({
      version,
      permanent,
      confirmPermanentStateCode: permanent.stateCode,
      communicationSameAsPermanent: true,
      communication: null,
    });
    const education = (item: Record<string, unknown>): Record<string, unknown> => ({
      version,
      items: [{ ...EDU1[0], ...item }, EDU1[1]],
    });

    await expectNoChange(w, a1.id, async () => {
      // (a), (b) The names of the parents.
      expectFieldErrors(
        await send('personal', { version, ...PERS1, fatherName: `SUBRATA ${MARK}` }, '\\ud800'),
        [{ path: 'fatherName', code: 'name_invalid' }],
      );
      expectFieldErrors(
        await send('personal', { version, ...PERS1, motherName: MARK }, '\\udc00'),
        [{ path: 'motherName', code: 'name_invalid' }],
      );
      // (c) to (f) The free text of an address.
      const texts: [Record<string, unknown>, string, string][] = [
        [{ ...ADDR1, line: `12/3 Road ${MARK}` }, '\\ud800', 'permanent.line'],
        [{ ...ADDR1, postOffice: `Usha${MARK}gram` }, '\\udfff', 'permanent.postOffice'],
        // A pair in the wrong order.
        [{ ...ADDR1, railwayStation: MARK }, '\\ude00\\ud83d', 'permanent.railwayStation'],
        [{ ...ADDR3, districtName: `Sample ${MARK}` }, '\\ud800', 'permanent.districtName'],
      ];
      for (const [permanent, escape, path] of texts) {
        expectFieldErrors(await send('address', address(permanent), escape), [
          { path, code: 'invalid_character' },
        ]);
      }
      // (g), (h) The education list.
      expectFieldErrors(
        await send('education', education({ board: `WB ${MARK} Board` }), '\\ud800'),
        [{ path: 'items.0.board', code: 'invalid_character' }],
      );
      expectFieldErrors(
        await send('education', education({ rollNumber: `0412${MARK}` }), '\\udbff'),
        [{ path: 'items.0.rollNumber', code: 'invalid_character' }],
      );
      // (i) The Aadhaar number.
      const i = await send('aadhaar', { version, aadhaar: `2341 2341 234${MARK}` }, '\\ud800');
      expect(i.status).toBe(422);
      expect(i.body).toStrictEqual({
        error: 'aadhaar_invalid',
        requestId: i.headers['x-request-id'] as string,
      });
      // (j) A master code.
      expectError(
        await send('address', address({ ...ADDR1, districtCode: `TD1${MARK}` }), '\\ud800'),
        400,
        'bad_request',
      );
    });

    // (k) A valid pair (U+1F600), as written and as an escaped pair.
    const k = await send('address', address({ ...ADDR1, line: `12/3 Road ${MARK}` }), '😀');
    expect(k.status).toBe(200);
    const kk = await send(
      'address',
      { ...address({ ...ADDR1, line: `12/3 Road ${MARK}` }), version: 4 },
      '\\ud83d\\ude00',
    );
    expect(kk.status).toBe(200);
    const stored = await w.central(async (client) => {
      const result = await client.query<{ bytes: Buffer; row: string }>(
        "select convert_to(perm_line, 'UTF8') as bytes, row_to_json(p)::text as row from candidate_profile p where account_id = $1",
        [a1.id],
      );
      return result.rows[0];
    });
    if (stored === undefined) throw new Error('no profile row');
    expect(stored.bytes.subarray(-4)).toStrictEqual(Buffer.from([0xf0, 0x9f, 0x98, 0x80]));
    expect(stored.bytes.toString('utf8')).toBe('12/3 Road 😀');
    expect(stored.row).not.toContain('�');
    expect(stored.row).not.toMatch(/\\ufffd/i);

    expect(answers.map((res) => res.status)).not.toContain(500);
    expect(eventsOf(c, 'profile_update_failed')).toEqual([]);
  });
});
