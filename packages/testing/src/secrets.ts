// Passwords and keys of the tests are made at run time, so that no secret text is in the
// repository (CI runs gitleaks on each commit). The label makes a value easy to see in a test.
import { randomBytes } from 'node:crypto';

export function testPassword(label: string): string {
  return `${label}-${randomBytes(12).toString('hex')}`;
}
