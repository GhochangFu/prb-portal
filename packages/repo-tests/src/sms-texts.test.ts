// R1-110 (design 17, 18): the README has the table of the approved SMS texts and the deploy step
// that finds a text without a DLT registration. No source file has a test header, and only the text
// that waits for approval has a placeholder ID.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from './paths.js';

const OTP_ID = '1207166005457296983';
const ACC_ID = '1207166005430640863';
const SUB_ID = '1207166005441553170';
const PWD_ID = '1207166005406234130';
const ALERT_ID = '1007000000000000015';
const WAITS = 'waits for approval';
const TEST_HEADER = 'WBPRBT';

// The 14 SMS codes, each with the name of its approved text and its ID.
const SMS_CODES: readonly (readonly [string, string, string])[] = [
  ['otp_registration_sms', 'WBPRB_OTP_VALIDATE', OTP_ID],
  ['otp_password_reset_sms', 'WBPRB_OTP_VALIDATE', OTP_ID],
  ['otp_contact_change_sms', 'WBPRB_OTP_VALIDATE', OTP_ID],
  ['otp_application_edit_sms', 'WBPRB_OTP_VALIDATE', OTP_ID],
  ['otp_contact_request_sms', 'WBPRB_OTP_VALIDATE', OTP_ID],
  ['account_registered_sms', 'WBPRB_ACC_', ACC_ID],
  ['account_password_changed_sms', 'WBPRB_newpwd', PWD_ID],
  ['application_complete_sms_en', 'WBPRB_APPLSUB', SUB_ID],
  ['application_complete_sms_bn', 'WBPRB_APPLSUB', SUB_ID],
  ['application_edited_sms_en', 'WBPRB_APPLSUB', SUB_ID],
  ['application_edited_sms_bn', 'WBPRB_APPLSUB', SUB_ID],
  ['account_security_notice_sms', 'WBPRB_ACC_ALERT', WAITS],
  ['contact_request_warning_sms_en', 'WBPRB_ACC_ALERT', WAITS],
  ['contact_request_done_sms_en', 'WBPRB_ACC_ALERT', WAITS],
];

// The files of git under the folders that are on the disk, relative to the repository root.
function gitFiles(...dirs: string[]): string[] {
  return execFileSync('git', ['ls-files', '--', ...dirs], { cwd: repoRoot, encoding: 'utf8' })
    .split('\n')
    .filter((file) => file !== '' && existsSync(join(repoRoot, file)));
}

function text(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The lines of a text, each with single spaces (prettier fills the cells of a table).
function flatRows(content: string): string[] {
  return content.split('\n').map((line) => line.replace(/ +/g, ' '));
}

describe('the approved SMS texts', () => {
  it('TC-R1-110-102 the README has the SMS table and the deploy step, and the sources have no test header', () => {
    const readme = text('README.md');
    const start = readme.indexOf('\n## OTP and notifications\n');
    expect(start).toBeGreaterThan(-1);
    const end = readme.indexOf('\n## ', start + 1);
    const section = readme.slice(start, end === -1 ? undefined : end);
    const rows = flatRows(section);

    for (const [code, name, id] of SMS_CODES) {
      const found = rows.filter((line) => line.startsWith(`| \`${code}\``));
      expect(found, code).toHaveLength(1);
      expect(found[0], code).toContain(`\`${name}\``);
      expect(found[0], code).toContain(id);
    }

    const flat = section.replace(/\s+/g, ' ');
    const missing = [
      'pnpm --filter @prb/notify cli check-sms-templates',
      'exit code 1',
      'sms_templates_not_registered',
    ].filter((words) => !flat.includes(words));
    expect(missing).toEqual([]);

    expect(readme).not.toContain(TEST_HEADER);
    expect(readme.replace(/\s+/g, ' ')).not.toContain(
      'Do not use the relay for candidates before package 2',
    );
    expect(readme).not.toMatch(/1007[0-9]{15}/);

    const sources = gitFiles('packages', 'apps').filter(
      (file) =>
        /^(packages|apps)\/[^/]+\/src\//.test(file) && !file.startsWith('packages/repo-tests/'),
    );
    expect(sources.length).toBeGreaterThan(100);
    expect(sources.filter((file) => text(file).includes(TEST_HEADER))).toEqual([]);
    const placeholders = sources.flatMap((file) => text(file).match(/1007[0-9]{15}/g) ?? []);
    expect([...new Set(placeholders)]).toEqual([ALERT_ID]);
  });
});
