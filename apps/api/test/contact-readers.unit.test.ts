// The files that read a contact value (R1-105, design section 9). A staff change of a lost value
// changes the account row only, so a file that keeps or sends a contact value must read the stored
// value of the account at send time. A new reader fails this test until a person checks it.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const MESSAGE =
  'add the file to CONTACT_READERS and check that it reads the stored value at send time';

// Each file with a contact value, and where the value comes from.
const CONTACT_READERS: Record<string, string> = {
  'apps/api/src/account/account.controller.ts': 'the account of the request',
  'apps/api/src/account/contact-change/contact-change.service.ts':
    'the account of the request and the locked row',
  'apps/api/src/account/notices.ts':
    'the account that the password change or the password reset read for its request',
  'apps/api/src/account/password-reset/password-reset.service.ts':
    'the account found by the login, again at each step',
  'apps/api/src/account/registration/draft.store.ts': 'the registration draft: no account yet',
  'apps/api/src/account/registration/registration.service.ts':
    'the registration draft and the new account',
  'apps/api/src/account/session/login-attempts.store.ts': 'the account of the password reset',
  'apps/api/src/account/session/login.service.ts': 'the login text of the request',
  'apps/api/src/application/application-edit.service.ts': 'the account of the request',
  'apps/api/src/contact-request/admin/contact-request.service.ts': 'the locked row of the account',
  'apps/api/src/contact-request/admin/finder.service.ts': 'the account row of the request',
  'apps/api/src/contact-request/candidate/public.service.ts':
    'the account row and the open request',
  'apps/api/src/drives/profile-input.ts': 'the account of the request',
  'apps/api/src/helpdesk/helpdesk.service.ts': 'the account row of the search',
  'apps/api/src/helpdesk/profile-read.ts': 'the account row of the detail',
  'apps/api/src/profile/profile.service.ts': 'the account of the request',
  'apps/api/src/staff/admin/staff-admin.service.ts': 'a staff account',
  'apps/api/src/staff/me/me.controller.ts': 'a staff account',
  'apps/api/src/staff/password-reset/staff-password-reset.service.ts': 'a staff account',
  'apps/api/src/staff/session/enrolment.service.ts': 'a staff account',
  'packages/accounts/src/rules/login.ts': 'the login text of a request',
  'packages/accounts/src/rules/password.ts': 'the person of a password check',
  'packages/accounts/src/store.ts': 'the account table',
  'packages/contact-requests/src/mask.ts': 'the masks of a contact request',
  'packages/documents/src/jobs/confirmation-job.ts': 'the account row at the run of the job',
  'packages/documents/src/jobs/edit-notice-job.ts': 'the account row at the run of the job',
  'packages/documents/src/legacy/marks.ts': 'the snapshot of the application',
  'packages/documents/src/legacy/model.ts': 'the snapshot of the application',
  'packages/drives/src/legacy-pages.ts': 'the snapshot of the application (the measure of the PDF)',
  'packages/notify/src/otp/pair.service.ts': 'the target of the 2 codes, given by the caller',
  'packages/profile/src/profile/view.ts': 'the account of the caller',
  'packages/staff/src/rules.ts': 'a staff account',
  'packages/ui/src/fixtures/layout.tsx': 'a message key of a fixture',
};

// A read of `.mobile`, of `account.email`, or a mobile or email taken out of an account with { }.
const READS = [
  /\.mobile\b/,
  /\baccount\??\.email\b/i,
  /\{[^{}]*\b(?:mobile|email)\b[^{}]*\}\s*=\s*(?:await\s+)?[\w.]*account/i,
];
// The packages with only test code.
const TEST_PACKAGES = ['repo-tests', 'test-world', 'testing'];
const COMMENTS = /\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm;

function readsContact(source: string): boolean {
  const code = source.replace(COMMENTS, '');
  return READS.some((pattern) => pattern.test(code));
}

// The source files of apps/*/src and packages/*/src, with no test and no test support.
function sourceFiles(): string[] {
  const files: string[] = [];
  for (const group of ['apps', 'packages']) {
    for (const name of readdirSync(join(ROOT, group))) {
      if (TEST_PACKAGES.includes(name)) continue;
      const src = join(ROOT, group, name, 'src');
      if (!existsSync(src)) continue;
      for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
        if (!/\.tsx?$/.test(file) || /\.(?:test|spec)\.tsx?$/.test(file)) continue;
        const path = relative(ROOT, join(src, file)).split('\\').join('/');
        if (!path.includes('/test-support/')) files.push(path);
      }
    }
  }
  return files.sort();
}

describe('the readers of a contact value', () => {
  it('TC-R1-105-74 (unit) each file that reads a contact value is in CONTACT_READERS', () => {
    const files = sourceFiles();
    expect(files.length).toBeGreaterThan(200);
    const readers = files.filter((file) => readsContact(readFileSync(join(ROOT, file), 'utf8')));
    const listed = Object.keys(CONTACT_READERS);
    expect(
      readers.filter((file) => !listed.includes(file)),
      MESSAGE,
    ).toEqual([]);
    // A listed file that reads no contact value: remove it from the list.
    expect(listed.filter((file) => !readers.includes(file))).toEqual([]);
  });

  it('TC-R1-105-74 (unit) the scan finds each form of a read and no comment', () => {
    for (const source of [
      'send(account.mobile)',
      'send(row.mobile)',
      'send(account?.email)',
      'const { id, email } = account;',
      'const { mobile } = await findAccountById(db, id);',
    ]) {
      expect(readsContact(source), source).toBe(true);
    }
    for (const source of ['// account.mobile', '/* row.mobile */ go()', 'const mobile = "x"']) {
      expect(readsContact(source), source).toBe(false);
    }
  });
});
