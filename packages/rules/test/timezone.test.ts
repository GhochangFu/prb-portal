import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { loadVectors } from './support/vectors.js';

const SCRIPT = fileURLToPath(new URL('./support/run-age-vectors.mjs', import.meta.url));

/** The vectors of TC-R1-09-45 to TC-R1-09-53 and TC-R1-09-70. */
const AGE_VECTORS = loadVectors().filter((vector) => {
  const n = Number(vector.tc.slice(-2));
  return (n >= 45 && n <= 53) || n === 70;
});

interface Output {
  zone: string;
  results: { id: string; actual: unknown }[];
}

describe('TC-R1-09-54 the age results do not depend on the time zone', () => {
  it.each(['Asia/Kolkata', 'America/Los_Angeles', 'Pacific/Kiritimati', 'UTC'])(
    'TC-R1-09-54 the age results do not depend on the time zone (%s)',
    (zone) => {
      const text = execFileSync(process.execPath, [SCRIPT], {
        env: { ...process.env, TZ: zone },
        encoding: 'utf8',
      });
      const output = JSON.parse(text) as Output;
      // ICU can give an older name of the same zone (Asia/Calcutta for Asia/Kolkata).
      const canonical = new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions()
        .timeZone;
      expect(output.zone).toBe(canonical);
      expect(AGE_VECTORS.length).toBeGreaterThan(0);
      expect(output.results).toHaveLength(AGE_VECTORS.length);
      for (const { id, actual } of output.results) {
        const vector = AGE_VECTORS.find((candidate) => candidate.id === id);
        expect(vector, id).toBeDefined();
        expect(actual, id).toEqual(vector?.expected);
      }
    },
  );
});
