// The checks of the save of an upload declaration (R1-60, lead decision L2): a bad body gives 400
// (a body larger than the limit of the candidate group gives 413), an unknown ID gives 404
// declaration_not_found and is never in SQL text, and the checks come in the order of L2.
import { describe, expect, it } from 'vitest';
import { expectError, type ApiApp } from './account-world.js';
import {
  DECL,
  P1,
  P4,
  T1,
  cand,
  draftRow,
  expectNothingWritten,
  fullDraft,
  neverLogged,
  photoAt,
  setClock,
  setTextVersions,
  tick,
  useDeclarationWorld,
  withDraft,
  type Cand,
} from './declaration-world.js';
import type { ProfileWorld } from './profile-world.js';

const world = useDeclarationWorld();

const DBW = 'wbp_cons_2024';
const CLOSE = '2024-04-05T23:59:59+05:30';
const OPENS = '2024-03-07T00:00:01+05:30';
const GOOD = { version: 4, textVersion: 1, lang: 'en', ticked: true };

// P1 at T1 with the draft D3 in wbp_cons_2024 (version 4).
async function d3(w: ProfileWorld, c: ApiApp): Promise<Cand> {
  const p1 = await withDraft(w, c, P1);
  neverLogged(p1.mobile, p1.email);
  expect((await fullDraft(c, p1.cookie)).body).toMatchObject({ version: 4 });
  return p1;
}

// GOOD with 1 key changed (undefined removes the key).
function body(key: keyof typeof GOOD, value: unknown): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...GOOD, [key]: value };
  if (value === undefined) Reflect.deleteProperty(copy, key);
  return copy;
}

// The statement log of PostgreSQL (log_statement = 'all' for the server of the test file).
let statementLogOn = false;
async function statementLog(w: ProfileWorld): Promise<string> {
  if (!statementLogOn) {
    const admin = await w.pg.admin('postgres');
    try {
      await admin.query("alter system set log_statement = 'all'");
      await admin.query('select pg_reload_conf()');
    } finally {
      await admin.end();
    }
    let value: string | undefined;
    for (let tries = 0; tries < 50 && value !== 'all'; tries += 1) {
      if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 100));
      const client = await w.pg.admin('postgres');
      try {
        value = (await client.query<{ log_statement: string }>('show log_statement')).rows[0]
          ?.log_statement;
      } finally {
        await client.end();
      }
    }
    if (value !== 'all') throw new Error('log_statement is not on');
    statementLogOn = true;
  }
  return w.pg.serverLog();
}

describe('the checks of the save of an upload declaration', () => {
  it('TC-R1-60-46 a bad body gives 400 and an unknown ID gives 404', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    const bad: [string, unknown][] = [
      ['[]', []],
      ['{}', {}],
      ['no version', body('version', undefined)],
      ['no textVersion', body('textVersion', undefined)],
      ['no lang', body('lang', undefined)],
      ['no ticked', body('ticked', undefined)],
      ['extra key x', { ...GOOD, x: 1 }],
      ['version 0', body('version', 0)],
      ["version '4'", body('version', '4')],
      ['version 4.5', body('version', 4.5)],
      ['textVersion 0', body('textVersion', 0)],
      ["textVersion '1'", body('textVersion', '1')],
      ["lang 'hi'", body('lang', 'hi')],
      ["lang 'EN'", body('lang', 'EN')],
      ["lang ''", body('lang', '')],
      ["ticked 'true'", body('ticked', 'true')],
      ['ticked 1', body('ticked', 1)],
      ['ticked null', body('ticked', null)],
    ];
    const ids = ['Photo', 'document', 'sig', "photo'--", 'x'.repeat(200)];
    const start = (await statementLog(w)).length;

    await expectNothingWritten(w, async () => {
      expectError(await DECL(c, p1.cookie, DBW, 'photo', undefined), 400, 'bad_request');
      for (const [name, value] of bad) {
        const res = await DECL(c, p1.cookie, DBW, 'photo', value);
        expect(res.status, name).toBe(400);
        expectError(res, 400, 'bad_request');
      }
      expectError(
        await DECL(c, p1.cookie, DBW, 'photo', undefined, { raw: '{"version":4,' }),
        400,
        'bad_request',
      );
      const text = JSON.stringify(GOOD);
      expectError(
        await DECL(c, p1.cookie, DBW, 'photo', undefined, {
          raw: text + ' '.repeat(16385 - text.length),
        }),
        413,
        'payload_too_large',
      );
      for (const id of ids) {
        const res = await DECL(c, p1.cookie, DBW, id, GOOD);
        expect(res.status, id).toBe(404);
        expectError(res, 404, 'declaration_not_found');
      }
    });
    // The ID is never in SQL text.
    const log = (await statementLog(w)).slice(start);
    expect(log).toContain('application_draft');
    expect(log).not.toContain("photo'--");
    expect(log).not.toContain('x'.repeat(200));
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(4);
  });

  it('TC-R1-60-47 the order of the checks', async () => {
    const w = world();
    setClock(w, T1);
    const c = await w.c();
    const p1 = await d3(w, c);
    const p4 = await cand(w, c, P4);
    neverLogged(p4.mobile, p4.email, '1998-06-15');

    await expectNothingWritten(w, async () => {
      // (a) No such drive.
      expectError(await DECL(c, p1.cookie, 'zz_none_2024', 'photo', GOOD), 404, 'drive_not_found');
      // (b) No draft.
      expectError(await DECL(c, p4.cookie, DBW, 'photo', GOOD), 404, 'draft_not_found');
      // (f) A newer text than the current text.
      expectError(
        await DECL(c, p1.cookie, DBW, 'photo', { ...GOOD, textVersion: 2 }),
        409,
        'declaration_outdated',
      );
      // (g) An older text than the current text.
      setTextVersions(c, photoAt(2));
      expectError(await DECL(c, p1.cookie, DBW, 'photo', GOOD), 409, 'declaration_outdated');
      setTextVersions(c, photoAt(1));
    });

    // (c) The last second of the window.
    setClock(w, CLOSE);
    let cookie = await w.login(c, p1.mobile, p1.password);
    const atClose = await DECL(c, cookie, DBW, 'photo', tick(4, 'en'));
    expect(atClose.status, atClose.text).toBe(200);
    expect((atClose.body as { version: number }).version).toBe(5);

    await expectNothingWritten(w, async () => {
      // (d) 1 second after the close.
      setClock(w, new Date(Date.parse(CLOSE) + 1000).toISOString());
      cookie = await w.login(c, p1.mobile, p1.password);
      expectError(await DECL(c, cookie, DBW, 'photo', untick5()), 409, 'drive_not_open');
      // (h) An unknown ID: the ID comes before the window.
      expectError(await DECL(c, cookie, DBW, 'sig', untick5()), 404, 'declaration_not_found');
      // (i) Text version 9: the window comes before the text version.
      expectError(
        await DECL(c, cookie, DBW, 'photo', { ...untick5(), textVersion: 9 }),
        409,
        'drive_not_open',
      );
      // (e) 1 second before the open.
      setClock(w, new Date(Date.parse(OPENS) - 1000).toISOString());
      cookie = await w.login(c, p1.mobile, p1.password);
      expectError(await DECL(c, cookie, DBW, 'photo', untick5()), 409, 'drive_not_open');
    });
    expect((await draftRow(w, DBW, p1.id))?.version).toBe(5);
  });
});

// An untick of the photo with the version 5.
function untick5(): Record<string, unknown> {
  return { version: 5, textVersion: 1, lang: 'en', ticked: false };
}
