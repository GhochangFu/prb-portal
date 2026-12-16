// The search of the helpdesk (R1-25, design §11.2 item 4): POST /admin/v1/helpdesk/search finds a
// candidate by application number, registration number, mobile number, e-mail address, or name with
// date of birth. The list has masked contact values, at most 20 items in the order of the
// registration number.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import { HW, S, T0, useHelpdeskWorld, type HIds, type HName } from './helpdesk-world.js';
import { expectError } from './staff-world.js';

const world = useHelpdeskWorld();

// The masked list item of an account of HW for SA1 (all drives).
const VIEW: Record<
  HName,
  { mobile: string; email: string; applications: number; last: string | null }
> = {
  H1: {
    mobile: '98XXXXX210',
    email: 'an***@example.com',
    applications: 2,
    last: '2026-12-16T08:00:00.000Z',
  },
  H2: {
    mobile: '98XXXXX002',
    email: 's.***@example.com',
    applications: 1,
    last: '2026-12-16T09:00:00.000Z',
  },
  H3: {
    mobile: '98XXXXX013',
    email: 'ra***@example.com',
    applications: 1,
    last: '2026-12-16T09:30:00.000Z',
  },
  H4: { mobile: '98XXXXX014', email: 'ra***@example.com', applications: 0, last: null },
  H5: { mobile: '98XXXXX015', email: 'ka***@example.com', applications: 0, last: null },
  H6: {
    mobile: '98XXXXX016',
    email: 'an***@example.com',
    applications: 1,
    last: '2026-12-16T09:50:00.000Z',
  },
};
const NUMBER: Record<HName, string> = {
  H1: 'WBPRB26R0000001',
  H2: 'WBPRB26R0000002',
  H3: 'WBPRB26R0000003',
  H4: 'WBPRB26R0000004',
  H5: 'WBPRB26R0000005',
  H6: 'WBPRB26R0000006',
};

function item(ids: HIds, name: HName) {
  const view = VIEW[name];
  return {
    candidateId: ids[name],
    registrationNo: NUMBER[name],
    name: HW[name].name,
    dateOfBirth: HW[name].dateOfBirth,
    mobile: view.mobile,
    email: view.email,
    applications: view.applications,
    lastActivityAt: view.last,
  };
}

function expectItems(res: request.Response, kind: string, items: unknown[], more = false): void {
  expect(res.status, res.text).toBe(200);
  expect(res.body).toStrictEqual({ kind, items, more });
}

async function signedInSA1() {
  const w = world();
  const ids = await w.hw();
  const { m, cookie } = await w.signedIn('SA1');
  return { w, ids, m, cookie };
}

describe('the helpdesk search', () => {
  it('TC-R1-25-23 a search by application number gives the masked list', async () => {
    const { ids, m, cookie } = await signedInSA1();
    const res = await S(m, cookie, { kind: 'application_no', value: 'KS26000001' });
    expect(res.headers['cache-control']).toBe('no-store');
    expectItems(res, 'application_no', [
      {
        candidateId: ids.H1,
        registrationNo: 'WBPRB26R0000001',
        name: 'ANANYA MONDAL',
        dateOfBirth: '2003-08-14',
        mobile: '98XXXXX210',
        email: 'an***@example.com',
        applications: 2,
        lastActivityAt: '2026-12-16T08:00:00.000Z',
      },
    ]);
    expect(res.text).not.toContain('9876543210');
    expect(res.text).not.toContain('ananya.mondal@');
  });

  it('TC-R1-25-24 the application number: the normal form, no such number, a deleted row, a bad form', async () => {
    const { ids, m, cookie } = await signedInSA1();
    for (const value of ['ks26000001', ' KS26000001 ']) {
      expectItems(await S(m, cookie, { kind: 'application_no', value }), 'application_no', [
        item(ids, 'H1'),
      ]);
    }
    for (const value of ['KS26000004', 'KS26000009']) {
      expectItems(await S(m, cookie, { kind: 'application_no', value }), 'application_no', []);
    }
    for (const value of ['KS2600000', 'KS26%', '']) {
      expectError(await S(m, cookie, { kind: 'application_no', value }), 400, 'bad_request');
    }
  });

  it('TC-R1-25-24 (cut) 51 rows of 1 application number give more true; 50 rows give more false', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    // The row of H1 sorts first (a UUID sorts before 'zz-' in "C" order); the other rows have no
    // account. The read of the number stops at 50 rows: the 51st row says that the read was cut.
    const insert = (from: number, to: number) =>
      w.pg.guardOff('prb_central', (c) =>
        c.query(
          "insert into public.candidate_summary (drive_code, application_id, candidate_id, application_no, application_state, payment_state, changed_at, version) select 'kpsi26', 1000 + g, case when g = 1 then $3 else 'zz-' || lpad(g::text, 3, '0') end, 'KS26000077', 'submitted', 'not_required', now(), 1 from pg_catalog.generate_series($1::int, $2::int) g",
          [from, to, ids.H1],
        ),
      );
    const body = { kind: 'application_no', value: 'KS26000077' };
    const found = (res: request.Response) =>
      (res.body as { items: { candidateId: string }[]; more: boolean }).items.map(
        (i) => i.candidateId,
      );
    await insert(1, 50);
    const exact = await S(m, cookie, body);
    expect(exact.status, exact.text).toBe(200);
    expect(found(exact)).toStrictEqual([ids.H1]);
    expect((exact.body as { more: boolean }).more).toBe(false);
    await insert(51, 51);
    const cut = await S(m, cookie, body);
    expect(cut.status, cut.text).toBe(200);
    expect(found(cut)).toStrictEqual([ids.H1]);
    expect((cut.body as { more: boolean }).more).toBe(true);
    const events = await w.helpdeskEvents();
    expect(events.at(-1)?.new_value).toStrictEqual({
      kind: 'application_no',
      resultCount: 1,
      more: true,
      candidateIds: [ids.H1],
    });
  });

  it('TC-R1-25-25 the registration number', async () => {
    const { ids, m, cookie } = await signedInSA1();
    for (const value of ['WBPRB26R0000004', 'wbprb26r0000004']) {
      const res = await S(m, cookie, { kind: 'registration_no', value });
      expectItems(res, 'registration_no', [item(ids, 'H4')]);
      expect((res.body as { items: { applications: number }[] }).items[0]).toMatchObject({
        applications: 0,
        lastActivityAt: null,
      });
    }
    expectItems(
      await S(m, cookie, { kind: 'registration_no', value: 'WBPRB26R0000099' }),
      'registration_no',
      [],
    );
    expectError(
      await S(m, cookie, { kind: 'registration_no', value: 'WBPRB26R000000' }),
      400,
      'bad_request',
    );
  });

  it('TC-R1-25-26 the mobile number: the normal form and the boundaries', async () => {
    const { w, ids, m, cookie } = await signedInSA1();
    const h7 = await w.candidate({
      name: 'PRIYA SEN',
      dateOfBirth: '2001-02-03',
      mobile: '6000000000',
      email: 'priya.sen@example.com',
    });
    for (const value of ['+91 98765 43210', '098765-43210']) {
      expectItems(await S(m, cookie, { kind: 'mobile', value }), 'mobile', [item(ids, 'H1')]);
    }
    const res = await S(m, cookie, { kind: 'mobile', value: '6000000000' });
    expect(res.status).toBe(200);
    expect(
      (res.body as { items: { candidateId: string }[] }).items.map((i) => i.candidateId),
    ).toEqual([h7]);
    expectItems(await S(m, cookie, { kind: 'mobile', value: '9999999999' }), 'mobile', []);
    for (const value of ['5999999999', '987654321', '98765432100', '98765', '']) {
      const bad = await S(m, cookie, { kind: 'mobile', value });
      expectError(bad, 400, 'bad_request');
      if (value !== '') expect(bad.text).not.toContain(value);
      expect(bad.text).not.toContain('value');
    }
  });

  it('TC-R1-25-27 the e-mail address: an equal compare, no wildcard, the maximum length', async () => {
    const { ids, m, cookie } = await signedInSA1();
    expectItems(
      await S(m, cookie, { kind: 'email', value: 'ANANYA.MONDAL@EXAMPLE.COM' }),
      'email',
      [item(ids, 'H1')],
    );
    expectItems(await S(m, cookie, { kind: 'email', value: ' s.rahman@example.com ' }), 'email', [
      item(ids, 'H2'),
    ]);
    const long = `${'a'.repeat(64)}@${'b'.repeat(185)}.com`;
    expect(long).toHaveLength(254);
    for (const value of [
      'ananya.mondal@example.co',
      '%@example.com',
      '_nanya.mondal@example.com',
      '*@example.com',
      long,
    ]) {
      expectItems(await S(m, cookie, { kind: 'email', value }), 'email', []);
    }
    for (const value of [`a${long}`, 'ananya']) {
      expectError(await S(m, cookie, { kind: 'email', value }), 400, 'bad_request');
    }
  });

  it('TC-R1-25-28 the name with the date of birth', async () => {
    const { ids, m, cookie } = await signedInSA1();
    const search = (value: string, dateOfBirth: string) =>
      S(m, cookie, { kind: 'name_dob', value, dateOfBirth });
    expectItems(await search('ANANYA MONDAL', '2003-08-14'), 'name_dob', [item(ids, 'H1')]);
    expectItems(await search('ANANYA MONDAL', '2003-08-15'), 'name_dob', [item(ids, 'H6')]);
    expectItems(await search('ANANYA MONDAL', '2003-08-13'), 'name_dob', []);
    expectItems(await search('ananya  mondal', '2003-08-14'), 'name_dob', [item(ids, 'H1')]);
  });

  it('TC-R1-25-30 Bengali text and spelling variants: the name compare of R1-08', async () => {
    const { ids, m, cookie } = await signedInSA1();
    const search = (value: string, dateOfBirth: string) =>
      S(m, cookie, { kind: 'name_dob', value, dateOfBirth });
    const bengali = 'রহিম শেখ'.normalize('NFC');
    for (const value of [bengali, bengali.normalize('NFD'), 'RAHIM SHEIKH', 'rahim   sheikh']) {
      const res = await search(value, '1998-05-02');
      expectItems(res, 'name_dob', [item(ids, 'H3'), item(ids, 'H4')]);
      expect(
        Buffer.from(res.text, 'utf8').includes(Buffer.from(`"name":"${bengali}"`, 'utf8')),
      ).toBe(true);
    }
    expectItems(await search('KARIM SHEIKH', '1998-05-02'), 'name_dob', [item(ids, 'H5')]);
    expectItems(await search('Sk. Rahaman', '1999-01-15'), 'name_dob', [item(ids, 'H2')]);
    expectItems(await search('Sk. Rahaman', '1998-05-02'), 'name_dob', []);
  });

  it('TC-R1-25-31 at most 20 items in the order of the registration number, then more', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    const seeded: string[] = [];
    const priya = async (n: number) => {
      seeded.push(
        await w.candidate({
          name: 'PRIYA DAS',
          dateOfBirth: '2000-01-01',
          mobile: String(7000000000 + n),
          email: `priya${String(n)}@example.com`,
        }),
      );
    };
    for (let n = 1; n <= 20; n += 1) await priya(n);
    const body = { kind: 'name_dob', value: 'PRIYA DAS', dateOfBirth: '2000-01-01' };
    const ids = (res: request.Response) =>
      (res.body as { items: { candidateId: string; registrationNo: string }[] }).items;
    const a = await S(m, cookie, body);
    expect(a.status).toBe(200);
    expect(ids(a).map((i) => i.candidateId)).toEqual(seeded);
    expect((a.body as { more: boolean }).more).toBe(false);
    await priya(21);
    const b = await S(m, cookie, body);
    expect(b.status).toBe(200);
    expect(ids(b).map((i) => i.candidateId)).toEqual(seeded.slice(0, 20));
    const numbers = ids(b).map((i) => i.registrationNo);
    expect(numbers).toEqual([...numbers].sort());
    expect((b.body as { more: boolean }).more).toBe(true);
    const events = await w.helpdeskEvents();
    expect(events.at(-1)?.new_value).toStrictEqual({
      kind: 'name_dob',
      resultCount: 20,
      more: true,
      candidateIds: seeded.slice(0, 20),
    });
  });

  // Seeds `count` accounts with the date of birth 1990-01-01 (as the superuser with no trigger),
  // registration numbers WBPRB26R0000001 up in this order; the name is PRIYA DAS for each number in
  // `priya`, else OTHER PERSON. Gives the IDs of the PRIYA DAS accounts in the order of the number.
  async function seedDate(
    w: ReturnType<typeof world>,
    count: number,
    priya: readonly number[],
  ): Promise<string[]> {
    await w.pg.guardOff('prb_central', (c) =>
      c.query(
        "insert into public.candidate_account (id, registration_no, name, date_of_birth, mobile, email, password_hash, password_changed_at, created_at, updated_at) select gen_random_uuid(), 'WBPRB26R' || lpad(n::text, 7, '0'), case when n = any($3::int[]) then 'PRIYA DAS' else 'OTHER PERSON' end, date '1990-01-01', (7100000000 + n)::text, 'cap' || n::text || '@example.com', '$argon2id$test-seed', $1, $1, $1 from generate_series(1, $2::int) as n",
        [new Date(T0), count, [...priya]],
      ),
    );
    const rows = await w.pg.guardOff('prb_central', (c) =>
      c.query<{ id: string }>(
        "select id::text as id from public.candidate_account where name = 'PRIYA DAS' and date_of_birth = date '1990-01-01' order by registration_no collate \"C\"",
      ),
    );
    return rows.rows.map((row) => row.id);
  }

  const PRIYA_1990 = { kind: 'name_dob', value: 'PRIYA DAS', dateOfBirth: '1990-01-01' };

  it('TC-R1-25-31 (pages) a match after the first 1000 accounts of the date is found, more false', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    // 1000 other names, then 1 match after them in the order of the registration number: the
    // search reads each page of the date (gate finding G1: no candidate is lost after 1000 rows).
    const [match] = await seedDate(w, 1001, [1001]);
    const res = await S(m, cookie, PRIYA_1990);
    expect(res.status, res.text).toBe(200);
    expect(
      (res.body as { items: { candidateId: string }[] }).items.map((i) => i.candidateId),
    ).toStrictEqual([match]);
    expect((res.body as { more: boolean }).more).toBe(false);
    const events = await w.helpdeskEvents();
    expect(events.at(-1)?.new_value).toStrictEqual({
      kind: 'name_dob',
      resultCount: 1,
      more: false,
      candidateIds: [match],
    });
  });

  it('TC-R1-25-31 (pages) exactly 1000 accounts of the date give more false', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    const [match] = await seedDate(w, 1000, [1000]);
    const res = await S(m, cookie, PRIYA_1990);
    expect(res.status, res.text).toBe(200);
    expect(
      (res.body as { items: { candidateId: string }[] }).items.map((i) => i.candidateId),
    ).toStrictEqual([match]);
    expect((res.body as { more: boolean }).more).toBe(false);
  });

  it('TC-R1-25-31 (pages) 21 matches across the page boundary give the first 20 and more true', async () => {
    const w = world();
    const { m, cookie } = await w.signedIn('SA1');
    const numbers = Array.from({ length: 21 }, (_v, at) => 990 + at); // 990 to 1010
    const matches = await seedDate(w, 1500, numbers);
    expect(matches).toHaveLength(21);
    const res = await S(m, cookie, PRIYA_1990);
    expect(res.status, res.text).toBe(200);
    expect(
      (res.body as { items: { candidateId: string }[] }).items.map((i) => i.candidateId),
    ).toStrictEqual(matches.slice(0, 20));
    expect((res.body as { more: boolean }).more).toBe(true);
  });
});
