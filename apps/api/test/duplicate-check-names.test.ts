// The duplicate check with names in Bengali script and with spelling variants of English names
// (R1-08), through the database: the trigger of the save, W8 and the stored names.
import { pairOf } from '@prb/duplicates';
import { describe, expect, it } from 'vitest';
import { useDuplicateWorld, type Candidate, type DuplicateWorld } from './duplicate-world.js';

const world = useDuplicateWorld();

function pairRow(x: Candidate, y: Candidate): { account_a: string; account_b: string } {
  const { accountA, accountB } = pairOf(x.account.id, y.account.id);
  return { account_a: accountA, account_b: accountB };
}

async function storedName(w: DuplicateWorld, candidate: Candidate): Promise<Buffer> {
  return w.central(async (c) => {
    const result = await c.query<{ name: string }>(
      'select name from public.candidate_account where id = $1',
      [candidate.account.id],
    );
    return Buffer.from(result.rows[0]?.name ?? '', 'utf8');
  });
}

const nfc = (text: string): Buffer => Buffer.from(text.normalize('NFC'), 'utf8');

describe('the duplicate check of names in Bengali and in English', () => {
  it('TC-R1-08-37 Bengali names, and a Bengali name against a romanised name', async () => {
    const w = world();
    const c8 = await w.candidate('C8');
    const c9 = await w.candidate('C9', { saved: false });
    const x3 = await w.register({
      name: 'RAHIM SHEIKH',
      dateOfBirth: '1998-03-10',
      mobile: '9876500021',
    });
    expect((await w.saveFather(x3, 'ABDUL KARIM')).status).toBe(200);
    await w.settle();

    // (a)
    expect((await w.saveFather(c9, 'সূব্রত মন্ডল')).status).toBe(200);
    await w.settle();
    const first = await w.entries();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ ...pairRow(c8, c9), status: 'open' });

    // (b)
    const x4 = await w.register({
      name: 'রহিম শেখ',
      dateOfBirth: '1998-03-10',
      mobile: '9876500022',
    });
    expect((await w.saveFather(x4, 'আব্দুল করিম')).status).toBe(200);
    await w.settle();

    // (c)
    const entries = await w.entries();
    expect(entries).toHaveLength(2);
    expect(await w.entryOf(c8, c9)).toMatchObject({ status: 'open' });
    expect(await w.entryOf(x3, x4)).toMatchObject({ status: 'open' });
    expect((await storedName(w, c8)).equals(nfc('অনন্যা মণ্ডল'))).toBe(true);
    expect((await storedName(w, c9)).equals(nfc('অনন্যা মন্ডল'))).toBe(true);
    expect((await storedName(w, x4)).equals(nfc('রহিম শেখ'))).toBe(true);
  });

  it('TC-R1-08-38 the check finds Sk. Rahaman and Shaikh Rahman, and changes no name', async () => {
    const w = world();
    const c3 = await w.candidate('C3');
    await w.settle();
    const c4 = await w.candidate('C4', { saved: false });

    expect((await w.saveFather(c4, 'ABDUL KARIM')).status).toBe(200);
    await w.settle();

    const entries = await w.entries();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ ...pairRow(c3, c4), status: 'open' });
    expect((await storedName(w, c3)).toString('utf8')).toBe('SK. RAHAMAN');
    expect((await storedName(w, c4)).toString('utf8')).toBe('SHAIKH RAHMAN');
  });
});
