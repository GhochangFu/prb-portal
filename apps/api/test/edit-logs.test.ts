// R1-22: the log lines and the spans of the edit: no value of the candidate, no code, no token, no
// old or new value; 1 line application_edited with fixed keys, 1 line application_edit_refused
// for each refusal.
import { describe, expect, it } from 'vitest';
import type { ApiApp } from './account-world.js';
import {
  B1,
  DE,
  E1,
  E2,
  E_MID,
  body,
  editDrive,
  editSmsJobs,
  editToken,
  eov,
  moveTo,
  plus,
  requestCode,
  save,
  submittedOn,
  withFailingEditAudit,
} from './edit-world.js';
import { logTexts } from './files-world.js';
import type { ProfileWorld } from './profile-world.js';
import { useSubmitWorld } from './submit-world.js';

const world = useSubmitWorld();

type Line = Record<string, unknown>;

async function setup(): Promise<{ w: ProfileWorld; c: ApiApp }> {
  const w = world();
  await editDrive(w, DE);
  return { w, c: await w.c() };
}

// The requests of TC-R1-22-14, -19 (c), -29, -32 (b), -36 and -52 (first request). The tokens.
async function run(w: ProfileWorld, c: ApiApp): Promise<string[]> {
  const tokens: string[] = [];
  // TC-52 (first request), then TC-14 with the same token.
  const a = await submittedOn(w, c, DE, E1);
  await moveTo(w, c, a, E_MID);
  // TC-29: a wrong code first.
  const otp = await requestCode(w, c, a, DE);
  expect((await eov(c, a.cookie, DE, otp === '123456' ? '654321' : '123456')).status).toBe(422);
  const ok = await eov(c, a.cookie, DE, otp);
  const token = String((ok.body as Line).verificationToken);
  tokens.push(token);
  // TC-32 (b).
  expect((await save(c, a.cookie, DE, B1('x'))).status).toBe(422);
  const failed = await withFailingEditAudit(w, DE, () => save(c, a.cookie, DE, B1(token)));
  expect(failed.status).toBe(500);
  expect((await save(c, a.cookie, DE, B1(token))).status).toBe(200);
  // TC-19 (c).
  const b = await submittedOn(w, c, DE, {
    ...E1,
    mobile: '9876620101',
    email: 'b.e1@example.test',
  });
  await moveTo(w, c, b, plus(E_MID, 61));
  const second = await editToken(w, c, b, DE);
  tokens.push(second);
  const bengali = '  কলকাতা পুলিশ  ';
  expect((await save(c, b.cookie, DE, body(second, { govt_organisation: bengali }))).status).toBe(
    200,
  );
  // TC-36.
  const e2 = await submittedOn(w, c, DE, E2, { service: 'N' });
  await moveTo(w, c, e2, plus(E_MID, 122));
  const third = await editToken(w, c, e2, DE);
  tokens.push(third);
  expect((await save(c, e2.cookie, DE, body(third, { category: 'G' }))).status).toBe(409);
  return tokens;
}

function forbidden(codes: string[], tokens: string[]): string[] {
  return [
    'RITWIK',
    'MOUMITA',
    '1996-02-20',
    '9876620001',
    'e1@example.test',
    'কলকাতা পুলিশ',
    'Kolkata Police',
    ...codes,
    ...tokens,
    'documents/',
    'X-Amz-Signature',
    'sig=',
    'old_values',
    'new_values',
    'oldValue',
    'newValue',
  ];
}

describe('the log lines and the spans of the edit', () => {
  it('TC-R1-22-56 no log line holds a value of the candidate, a code or a token; application_edited has fixed keys', async () => {
    const { w, c } = await setup();
    const tokens = await run(w, c);
    const codes = (await editSmsJobs(w)).map((job) => job.code);
    const { lines } = logTexts();
    lines.forEach((text, index) => {
      forbidden(codes, tokens).forEach((value, at) => {
        expect(text.includes(value), `log line ${String(index)} has the text ${String(at)}`).toBe(
          false,
        );
      });
    });
    const events = lines.map((line) => JSON.parse(line) as Line);
    const submitted = events.find((line) => line.event === 'application_submitted');
    if (submitted === undefined) throw new Error('no application_submitted line');
    // The logger keys: the keys of the submit line except its own keys.
    const own = ['event', 'accountId', 'driveCode', 'configVersion', 'requestId'];
    const loggerKeys = Object.keys(submitted).filter((key) => !own.includes(key));
    const edited = events.filter((line) => line.event === 'application_edited');
    expect(edited).toHaveLength(2);
    for (const line of edited) {
      expect(
        Object.keys(line)
          .filter((key) => !loggerKeys.includes(key))
          .sort(),
      ).toStrictEqual(['accountId', 'driveCode', 'editNo', 'event', 'requestId']);
      expect(line).toMatchObject({ driveCode: DE, editNo: 1 });
    }
    const refused = events.filter((line) => line.event === 'application_edit_refused');
    expect(refused.map((line) => line.code)).toEqual(
      expect.arrayContaining(['otp_invalid', 'verification_invalid', 'not_eligible']),
    );
    for (const line of refused) {
      expect(
        Object.keys(line)
          .filter((key) => !loggerKeys.includes(key))
          .sort(),
      ).toStrictEqual(['accountId', 'code', 'driveCode', 'event', 'requestId']);
    }
  });

  it('TC-R1-22-57 no span holds a value of the candidate, a code or a token; the route of E is the template', async () => {
    const { w, c } = await setup();
    const tokens = await run(w, c);
    const codes = (await editSmsJobs(w)).map((job) => job.code);
    const { spans } = logTexts();
    spans.forEach((text, index) => {
      // The statement of a database span names the columns old_values and new_values (the values
      // are bound parameters, never in the text); these 2 names are allowed in a span.
      const statement = /"db\.(statement|query\.text)"/.test(text);
      const words = forbidden(codes, tokens).filter(
        (word) => !(statement && ['old_values', 'new_values'].includes(word)),
      );
      words.forEach((value, at) => {
        expect(text.includes(value), `span ${String(index)} has the text ${String(at)}`).toBe(
          false,
        );
      });
    });
    expect(
      spans.some((text) => text.includes('/candidate/v1/drives/:driveCode/application/edit')),
    ).toBe(true);
    expect(spans.some((text) => text.includes(`/drives/${DE}/application/edit`))).toBe(false);
  });
});
