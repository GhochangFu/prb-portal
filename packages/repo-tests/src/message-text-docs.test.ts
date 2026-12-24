// R1-113: the documents name the saved text of a message (owner decisions D1 and D2).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { repoRoot } from './paths.js';

function textOf(file: string): string {
  return readFileSync(join(repoRoot, file), 'utf8');
}

// The text from a heading to the next heading of the same or a higher level.
function section(text: string, heading: string): string {
  const level = heading.indexOf(' ');
  const lines = text.split('\n');
  const start = lines.indexOf(heading);
  expect(start, heading).toBeGreaterThanOrEqual(0);
  const next = lines.findIndex(
    (line, i) => i > start && /^#+ /.test(line) && line.indexOf(' ') <= level,
  );
  return lines
    .slice(start, next === -1 ? undefined : next)
    .join(' ')
    .replace(/\s+/g, ' ');
}

it('TC-R1-113-27 the README, the store header and the design name the saved text', () => {
  const readme = section(textOf('README.md'), '### The table `notification_log`');
  for (const word of [
    '0033_notification_text.sql',
    '`subject`',
    '`message_text`',
    '`recipient`',
    '`expires_at`',
    'in clear',
    '`staff_password_reset`',
    '`******`',
    'log_parameter_max_length',
  ]) {
    expect(readme, word).toContain(word);
  }
  expect(readme).toMatch(/before (this|the) migration has no text/);
  expect(readme).toMatch(/text is null/);
  expect(readme).not.toMatch(/No column holds a text/);

  const store = textOf('packages/notify/src/log-store.ts');
  const header = store.slice(0, store.indexOf('import ')).replace(/\n\/\/ /g, ' ');
  expect(header).not.toContain('never a text');
  expect(header).toContain('the full recipient');

  const design = textOf('docs/superpowers/specs/2026-12-05-prb-portal-design.md');
  const security = section(design, '## 16. Security');
  const notifications = section(design, '## 18. Notifications');
  for (const text of [security, notifications]) {
    expect(text).toContain('`notification_log`');
    expect(text).toContain('D1');
    expect(text).toMatch(/only after it ended/);
    expect(text).toContain('D2');
  }
  expect(security).toMatch(
    /No secret in code, in configuration files or in tables \(exception: [^)]*D1/,
  );
  // Only the login of the admin group reads the messages.
  for (const text of [readme, security]) {
    expect(text).toMatch(/`prb_app` can (only )?insert a row and select only the column `job_id`/);
    expect(text).toMatch(/`prb_admin`[^.]* can select the (table|messages)/);
  }
  expect(security).not.toMatch(/Each application login can select the text/);
  expect(header).toContain('SELECT of job_id only');
});
