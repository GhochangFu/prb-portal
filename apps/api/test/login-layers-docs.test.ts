// The documents of the 2 layers of the login limit (R1-72, delivery §3 docs gate): each login text
// has its own subject, the hidden counter of the account, the 401 of a hidden refusal, the clears,
// the decoy subject, the log field `layer`, the Redis keys and the deployment note. The ROADMAP row
// R1-72 is in review (or done) with its item plan.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
}

// The paragraph of the text that starts with the start text, up to the next empty line.
function paragraph(readme: string, start: string): string {
  const from = readme.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = readme.indexOf('\n\n', from + start.length);
  return readme.slice(from, to === -1 ? undefined : to);
}

describe('the documents of the 2 layers of the login limit', () => {
  it('TC-R1-72-11 the README has the 2 layers of the login limit, the 401 of a hidden refusal, the clears and the deployment note', () => {
    const readme = read('README.md');
    // Each run of white space as 1 space: a sentence can wrap at any word.
    const text = readme.replace(/\s+/g, ' ');
    const rows = readme.split('\n').filter((line) => line.startsWith('|'));

    const old = 'Its subject is 1 account (with the mobile number or the registration number)';
    expect(text.includes(old), old).toBe(false);
    for (const part of [
      'Each login text (the mobile number, the registration number, or a text with no account) has its own subject',
      'hidden counter',
      'the answer of a wrong password',
      'with no password check',
      'A right password clears both layers',
      'clears the account and its 2 login texts',
      '`decoy:<text>`',
    ]) {
      expect(text.includes(part), part).toBe(true);
    }
    expect(rows.some((row) => row.includes('`login_refused`') && row.includes('`layer`'))).toBe(
      true,
    );

    const deployment = paragraph(readme, '**Deployment of R1-72.**').replace(/\s+/g, ' ');
    for (const part of ['No migration', '`401`', '900 s']) {
      expect(deployment, part).toContain(part);
    }

    const keyRows = rows
      .filter(
        (row) => row.startsWith('| `login:lim:a:<h>`') || row.startsWith('| `login:lim:p:<h>`'),
      )
      .join('\n');
    for (const subject of ['`login:<text>`', '`account:<account ID>`', '`decoy:<text>`']) {
      expect(keyRows, subject).toContain(subject);
    }

    // The ROADMAP row: in review (or done) with the item plan. The pull request cell is empty until
    // the pull request exists, or has the link of the pull request.
    const row = read('ROADMAP.md')
      .split('\n')
      .find((line) => line.startsWith('| R1-72 '));
    expect(row).toBeDefined();
    const cells = (row ?? '').split('|').map((cell) => cell.trim());
    expect(cells.some((cell) => cell === '`review`' || cell === '`done`')).toBe(true);
    expect(row).toContain('[item plan](docs/superpowers/plans/items/R1-72-login-subject-link.md)');
    expect(cells.at(-2)).toMatch(
      /^$|^\[#(\d+)\]\(https:\/\/github\.com\/GhochangFu\/prb-portal\/pull\/\1\)$/,
    );
  });
});
