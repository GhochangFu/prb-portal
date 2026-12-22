// The documents of the hashed IP keys of the OTP limit (R1-71, delivery §3 docs gate): the key rows
// with `<IP hash>`, the hash rule, the change of OTP_HMAC_KEY, the upgrade note and the staff key
// row. The ROADMAP row R1-71 is in review (or done) with its item plan.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(name: string): string {
  return readFileSync(new URL(`../../../${name}`, import.meta.url), 'utf8');
}

// The text from the start text up to the end text (or, with no end text, to the next empty line).
function part(readme: string, start: string, end = '\n\n'): string {
  const from = readme.indexOf(start);
  expect(from, start).toBeGreaterThanOrEqual(0);
  const to = readme.indexOf(end, from + start.length);
  expect(to, end).toBeGreaterThan(from);
  return readme.slice(from, to);
}

// Each run of white space as 1 space: a sentence can wrap at any word.
function flat(value: string): string {
  return value.replace(/\s+/g, ' ');
}

describe('the documents of the hashed IP keys of the OTP limit', () => {
  it('TC-R1-71-30 the README and the ROADMAP have the hashed IP keys and the upgrade note', () => {
    const readme = read('README.md');
    const lines = readme.split('\n');
    const rows = lines.filter((line) => line.startsWith('|'));

    for (const key of [
      '| `otp:ip:req:<IP hash>:<window number>`',
      '| `otp:ip:verify:<IP hash>:<window number>`',
    ]) {
      expect(
        rows.filter((row) => row.startsWith(key)),
        key,
      ).toHaveLength(1);
    }

    const limits = flat(
      part(readme, '### Limits and Redis keys', '### The queue and the retry rule'),
    );
    for (const text of [
      '`<IP hash>`',
      '`ip:<IP limit key>`',
      'HMAC-SHA256',
      'a code, a recipient, a token or an IP address',
    ]) {
      expect(limits, text).toContain(text);
    }

    expect(flat(part(readme, '- A new `OTP_HMAC_KEY`', '\n- '))).toContain('each IP address');

    const upgrade = part(readme, 'Upgrade note (R1-71)');
    const upgradeFlat = flat(upgrade);
    for (const text of [
      '`otp:ip:<kind>:<IP limit key>:<window number>`',
      'not read',
      '660 s',
      '1 window',
      '2 times',
      'together',
    ]) {
      expect(upgradeFlat, text).toContain(text);
    }

    const staff = rows.find((row) => row.includes('otp:state:staff_password_reset:<h>'));
    expect(staff).toBeDefined();
    expect(staff).toContain('`otp:ip:req:<h>:<n>`');
    expect(staff).toContain('`otp:ip:verify:<h>:<n>`');

    // Outside the upgrade note, no line names an IP key with the address in clear.
    const outside = readme.replace(upgrade, '');
    for (const line of outside.split('\n')) {
      expect(line).not.toMatch(/otp:ip:[^`]*<(IP limit key|k|ip)>/);
    }

    // The ROADMAP row: in review (or done) with the item plan. The pull request cell is empty until
    // the pull request exists, or has the link of the pull request.
    const row = read('ROADMAP.md')
      .split('\n')
      .find((line) => line.startsWith('| R1-71 '));
    expect(row).toBeDefined();
    const cells = (row ?? '').split('|').map((cell) => cell.trim());
    expect(cells.some((cell) => cell === '`review`' || cell === '`done`')).toBe(true);
    expect(row).toContain('[item plan](docs/superpowers/plans/items/R1-71-otp-ip-key-hash.md)');
    expect(cells.at(-2)).toMatch(
      /^$|^\[#(\d+)\]\(https:\/\/github\.com\/GhochangFu\/prb-portal\/pull\/\1\)$/,
    );
  });
});
