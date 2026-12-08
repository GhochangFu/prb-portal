// The names of a registration (R1-06, owner answer Q7, Review Focus 4): a Bengali name is stored
// in NFC and comes back as it is; a Latin name is stored in capital letters with its spelling. R1-06
// does not change a spelling, so that the duplicate check (R1-08) can compare the names.
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT,
  P1,
  P2,
  SESSION_COOKIE,
  sessionTokenOf,
  useAccountWorld,
} from './account-world.js';
import {
  ANANYA,
  REG_START,
  accountRows,
  completeDraft,
  draftOf,
  readyDraft,
  startDraft,
} from './registration-helpers.js';

const world = useAccountWorld();

// B1 of the conventions: অনন্যা মণ্ডল in NFC. B1d: the same name in NFD.
const B1 = 'অনন্যা মণ্ডল'.normalize('NFC');
const B1D = B1.normalize('NFD');
// A Bengali name with U+09CB (BENGALI VOWEL SIGN O): its NFD form has U+09C7 U+09BE, so the NFD
// and the NFC texts are different.
const B2 = 'শোভন বসু'.normalize('NFC');
const B2D = B2.normalize('NFD');
const ZWJ_NAME = 'র‍্যাম রায়';

describe('the names of a registration', () => {
  it('TC-R1-06-25 a Bengali name is stored in NFC and comes back as it is', async () => {
    const w = world();
    const c = await w.c();
    expect(B2D).not.toBe(B2);

    // B1 and B1d, and B2 in NFD.
    const registered: { mobile: string; name: string; cookie: string }[] = [];
    for (const [mobile, name] of [
      ['9876500003', B1],
      ['9876500004', B1D],
      ['9876500005', B2D],
    ] as const) {
      const r = await readyDraft(w, c, { mobile, name });
      const res = await completeDraft(c, r, P1);
      expect(res.status).toBe(201);
      registered.push({ mobile, name, cookie: `${SESSION_COOKIE}=${sessionTokenOf(res)}` });
    }

    const rows = await accountRows(w);
    const nameOf = (mobile: string): string =>
      rows.find((row) => row.mobile === mobile)?.name ?? '';
    expect(Buffer.from(nameOf('9876500003'))).toEqual(Buffer.from(B1));
    expect(Buffer.from(nameOf('9876500004'))).toEqual(Buffer.from(nameOf('9876500003')));
    expect(nameOf('9876500005')).toBe(B2);

    for (const { mobile, cookie } of registered) {
      const res = await c.send('get', ACCOUNT, { cookie });
      expect(res.status).toBe(200);
      const expected = mobile === '9876500005' ? B2 : 'অনন্যা মণ্ডল';
      expect((res.body as { name: string }).name).toBe(expected);
    }

    // The name with U+200D keeps U+200D in the draft.
    const zwj = await startDraft(w, c, { mobile: '9876500006', name: ZWJ_NAME });
    const draft = await draftOf(w, zwj);
    expect(draft?.name).toBe(ZWJ_NAME.normalize('NFC'));
    expect(draft?.name).toContain('‍');

    // 100 code points: accepted. 101: 400.
    await startDraft(w, c, { mobile: '9876500007', name: 'অ'.repeat(100) });
    const token = await w.tok('registration', 'sms', '9876500008', { direct: true });
    const long = await c.send('post', REG_START, {
      body: { ...ANANYA, mobile: '9876500008', name: 'অ'.repeat(101), verificationToken: token },
    });
    expect(long.status).toBe(400);
    expect(long.body).toMatchObject({ error: 'bad_request' });
  });

  it('TC-R1-06-26 2 spellings of a name make 2 accounts with the names as given', async () => {
    const w = world();
    const c = await w.c();
    for (const [mobile, name, password] of [
      ['9876500002', 'Sk. Rahaman', P1],
      ['9876500003', 'Shaikh Rahman', P2],
    ] as const) {
      const r = await readyDraft(w, c, { mobile, name, dateOfBirth: '1999-01-31' });
      const res = await completeDraft(c, r, password);
      expect(res.status).toBe(201);
    }
    const rows = await accountRows(w);
    expect(rows.map((row) => [row.mobile, row.name, row.dateOfBirth])).toEqual([
      ['9876500002', 'SK. RAHAMAN', '1999-01-31'],
      ['9876500003', 'SHAIKH RAHMAN', '1999-01-31'],
    ]);
  });
});
