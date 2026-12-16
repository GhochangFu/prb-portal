// The list of the duplicate queue (R1-26): the filters status, drive and olderThanDays, the count
// of the filter (total) and the list of the ready drives (drives). A bad query gives 400 with no
// detail and no audit row.
import type request from 'supertest';
import { describe, expect, it } from 'vitest';
import type { Row } from './account-world.js';
import { R1, dd, dg, dl, type DuplicateWorld } from './duplicate-world.js';
import {
  READY,
  type Fq,
  at26,
  expectPlainError,
  fq,
  signIn,
  useQueueWorld,
} from './queue-world.js';
import { IPA, expectActor, records } from './staff-world.js';
import { UL1, linkOf, ub } from './unlink-world.js';

const world = useQueueWorld();

interface QueueBody {
  items: {
    id: string;
    status: string;
    detectedAt: string;
    score: number;
    accounts: Record<string, unknown>[];
  }[];
  nextCursor: string | null;
  total: number;
  drives: string[];
}

const bodyOf = (res: request.Response): QueueBody => res.body as QueueBody;
const ids = (res: request.Response): string[] => bodyOf(res).items.map((item) => item.id);

// The IDs of the names of FQ.
const qs = (f: Fq, names: (keyof Fq['q'])[]): string[] => names.map((name) => f.q[name]);

// The list and the count of the answer.
function expectList(res: request.Response, expected: string[], label: string): void {
  expect(res.status, label).toBe(200);
  expect(ids(res), label).toStrictEqual(expected);
  expect(bodyOf(res).total, label).toBe(expected.length);
}

async function tableRows(w: DuplicateWorld): Promise<{ entries: Row[]; summary: Row[] }> {
  return w.central(async (c) => ({
    entries: (await c.query<Row>('select * from public.duplicate_entry order by detected_at, id'))
      .rows,
    summary: (
      await c.query<Row>(
        'select * from public.candidate_summary order by drive_code, application_id',
      )
    ).rows,
  }));
}

describe('the list, the filters and the count of the duplicate queue', () => {
  it('TC-R1-26-13 the list gives the open pairs, oldest first, with the count and the drive list', async () => {
    const w = world();
    const f = await fq(w);
    const pu4 = await signIn(w, f, 'PU4');

    const res = await dl(f.m, { cookie: pu4.cookie });

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = bodyOf(res);
    expect(Object.keys(body).sort()).toStrictEqual(['drives', 'items', 'nextCursor', 'total']);
    expect(ids(res)).toStrictEqual(qs(f, ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6']));
    for (const item of body.items) {
      expect(Object.keys(item).sort()).toStrictEqual(
        ['accounts', 'detectedAt', 'id', 'score', 'status'].sort(),
      );
      expect(item.accounts).toHaveLength(2);
      for (const account of item.accounts) {
        expect(Object.keys(account).sort()).toStrictEqual(
          ['fatherName', 'motherName', 'name', 'registrationNo'].sort(),
        );
      }
    }
    expect(body.total).toBe(6);
    expect(body.drives).toStrictEqual([...READY]);
    expect(body.nextCursor).toBeNull();
    for (const one of f.a) {
      expect(res.text).not.toContain(one.account.id);
      expect(res.text).not.toContain(one.mobile);
    }
    expect(res.text).not.toContain('@example.test');
  });

  it('TC-R1-26-14 the drive filter takes a pair when 1 of its 2 accounts has an application in the drive', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');

    expectList(await dl(f.m, { cookie }, '?drive=kpsi26'), qs(f, ['Q1', 'Q3', 'Q4', 'Q6']), '(a)');
    expectList(await dl(f.m, { cookie }, '?drive=wbpc26'), qs(f, ['Q2', 'Q4', 'Q5']), '(b)');
  });

  it('TC-R1-26-82 a draft (negative id) does not put a pair in the drive filter; a submitted application does', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');

    // a12 has only a draft in wbpc26: Q6 (a11, a12) is not in the wbpc26 list.
    expectList(await dl(f.m, { cookie }, '?drive=wbpc26'), qs(f, ['Q2', 'Q4', 'Q5']), '(a)');
    // a2 has only a draft in kpsi26: Q9 (a2, a4) is not in the kpsi26 list of its state.
    expectList(
      await dl(f.m, { cookie }, '?status=not_duplicate&drive=kpsi26'),
      qs(f, ['Q8']),
      '(b)',
    );
    // a11 has a submitted application in kpsi26: Q6 is in the kpsi26 list.
    expect(ids(await dl(f.m, { cookie }, '?drive=kpsi26')), '(c)').toContain(f.q.Q6);
  });

  it('TC-R1-26-15 the age filter takes a pair at the exact limit and not 1 ms later', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');

    expectList(
      await dl(f.m, { cookie }, '?olderThanDays=7'),
      qs(f, ['Q1', 'Q2', 'Q3', 'Q4']),
      '(a)',
    );
    expectList(await dl(f.m, { cookie }, '?olderThanDays=30'), qs(f, ['Q1', 'Q2']), '(b)');
    expectList(
      await dl(f.m, { cookie }, '?olderThanDays=1'),
      qs(f, ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']),
      '(c)',
    );
    const d = await dl(f.m, { cookie }, '?olderThanDays=365');
    expectList(d, [], '(d)');
    expect(bodyOf(d).nextCursor).toBeNull();
    at26(w, 0.001);
    expectList(
      await dl(f.m, { cookie }, '?olderThanDays=7'),
      qs(f, ['Q1', 'Q2', 'Q3', 'Q4', 'Q5']),
      '(e)',
    );
  });

  it('TC-R1-26-16 the filters are joined with AND, and total is the count of the filter', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PA1');

    const cases: [string, (keyof Fq['q'])[], string][] = [
      ['drive=kpsi26&olderThanDays=30', ['Q1'], 'open'],
      ['drive=wbpc26&olderThanDays=7', ['Q2', 'Q4'], 'open'],
      ['status=duplicate', ['Q7'], 'duplicate'],
      ['status=duplicate&drive=wbpc26', [], 'duplicate'],
      ['status=not_duplicate', ['Q8', 'Q9'], 'not_duplicate'],
      ['status=not_duplicate&drive=wbpc26', ['Q9'], 'not_duplicate'],
      ['status=not_duplicate&drive=kpsi26', ['Q8'], 'not_duplicate'],
      ['status=open', ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6'], 'open'],
    ];
    for (const [query, names, status] of cases) {
      const res = await dl(f.m, { cookie }, `?${query}`);
      expectList(res, qs(f, names), query);
      for (const item of bodyOf(res).items) expect(item.status, query).toBe(status);
    }
  });

  it('TC-R1-26-17 a bad query gives 400 with no detail and no audit row', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const before = await w.auditCounts();

    const queries = [
      'drive=wbps26',
      'drive=zz99',
      'drive=KPSI26',
      'drive=kpsi26%20',
      'drive=',
      `drive=a${'b'.repeat(53)}`,
      'drive=kpsi26&drive=wbpc26',
      ...['0', '366', '07', '7.5', '-1', '1e1', 'abc', ''].map((n) => `olderThanDays=${n}`),
      'olderThanDays=7&olderThanDays=30',
      'status=Open',
      'status=linked',
      'status=open&status=duplicate',
      'sort=score',
      'orderBy=name',
      `accountId=${f.a[0]?.account.id ?? ''}`,
      'table=candidate_summary',
    ];
    expect(queries).toHaveLength(23);
    for (const query of queries) {
      const res = await dl(f.m, { cookie }, `?${encodeURI(query)}`);
      expectPlainError(res, 400, 'bad_request');
      expect(res.text, query).not.toContain('select');
    }
    expect(await w.auditCounts()).toStrictEqual(before);
  });

  it('TC-R1-26-18 SQL text in a filter value gives 400 and changes nothing', async () => {
    const w = world();
    const f = await fq(w);
    const { cookie } = await signIn(w, f, 'PU4');
    const rows = await tableRows(w);

    const queries = [
      `drive=${encodeURIComponent("kpsi26' OR '1'='1")}`,
      'drive=kpsi26%00',
      `drive=${encodeURIComponent('kpsi26;drop table duplicate_entry')}`,
      `olderThanDays=${encodeURIComponent('7 OR 1=1')}`,
      `olderThanDays=${encodeURIComponent('7;drop table candidate_summary')}`,
      `status=${encodeURIComponent("open' --")}`,
    ];
    for (const query of queries) {
      expectPlainError(await dl(f.m, { cookie }, `?${query}`), 400, 'bad_request');
    }
    expect(await tableRows(w)).toStrictEqual(rows);
    const pgErrors = records(f.m).filter((line) => {
      const err = line.err as Record<string, unknown> | undefined;
      const code = line.errorCode ?? line.code;
      return (
        (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) ||
        (err !== undefined && 'severity' in err)
      );
    });
    expect(pgErrors).toStrictEqual([]);
  });

  it('TC-R1-26-19 an empty queue has total 0 and the drive list', async () => {
    const w = world();
    at26(w, 0);
    const pu4 = await w.staff('PU4');
    const m = await w.admin();
    const cookie = await w.staffLogin(m, pu4);
    const empty = { items: [], nextCursor: null, total: 0, drives: [...READY] };

    const first = await dl(m, { cookie });
    const second = await dl(m, { cookie }, '?drive=kpsi26&olderThanDays=30');

    expect(first.status).toBe(200);
    expect(first.body).toStrictEqual(empty);
    expect(second.status).toBe(200);
    expect(second.body).toStrictEqual(empty);
  });

  it('TC-R1-26-08 a PRB admin reads each state of the queue and unlinks, and cannot decide', async () => {
    const w = world();
    const f = await fq(w);
    const pa1 = await signIn(w, f, 'PA1');
    const cookie = pa1.cookie;
    const before = {
      list: (await w.auditEvents('duplicate.list_read')).length,
      read: (await w.auditEvents('duplicate.read')).length,
      unlink: (await w.auditEvents('duplicate.unlink')).length,
      decide: (await w.auditEvents('duplicate.decide')).length,
    };

    const reads = [
      await dl(f.m, { cookie }),
      await dl(f.m, { cookie }, '?status=duplicate'),
      await dl(f.m, { cookie }, '?status=not_duplicate'),
      await dg(f.m, f.q.Q1, { cookie }),
      await dg(f.m, f.q.Q7, { cookie }),
    ];
    const decisions = [
      await dd(f.m, f.q.Q1, { decision: 'duplicate', reason: R1 }, { cookie }),
      await dd(f.m, f.q.Q1, { decision: 'not_duplicate', reason: R1 }, { cookie }),
    ];
    const unlink = await ub(f.m, f.q.Q7, UL1, { cookie });

    expect(reads.map((res) => res.status)).toStrictEqual([200, 200, 200, 200, 200]);
    expect(reads.slice(0, 3).map((res) => bodyOf(res).total)).toStrictEqual([6, 1, 2]);
    for (const res of decisions) expectPlainError(res, 403, 'forbidden');
    const q1 = (await w.entries()).find((row) => row.id === f.q.Q1);
    expect(q1?.status).toBe('open');
    expect(await linkOf(w, f.q.Q1)).toBeUndefined();
    expect(unlink.status).toBe(200);
    expect((unlink.body as { status: string }).status).toBe('not_duplicate');

    const lists = (await w.auditEvents('duplicate.list_read')).slice(before.list);
    const entryReads = (await w.auditEvents('duplicate.read')).slice(before.read);
    expect(lists).toHaveLength(3);
    expect(entryReads).toHaveLength(2);
    [...lists, ...entryReads].forEach((row, index) => {
      expect(row.actor_role).toBe('prb_admin');
      expectActor(row, pa1.seeded.account, IPA, reads[index] as request.Response);
    });
    expect((await w.auditEvents('duplicate.unlink')).length - before.unlink).toBe(1);
    expect((await w.auditEvents('duplicate.decide')).length - before.decide).toBe(0);
  });
});
