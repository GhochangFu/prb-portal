// The entry `@prb/staff/catalogue` (R1-24 planner decision D12): the console imports `allows`
// from it. It must not load the store or the password hasher.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('@prb/staff/catalogue', () => {
  it('TC-R1-24-32 (entry) @prb/staff/catalogue gives allows with no store', async () => {
    const entry: Record<string, unknown> = await import('@prb/staff/catalogue');
    expect(typeof entry.allows).toBe('function');
    expect(entry.PERMISSIONS).toBeTypeOf('object');

    const text = await readFile(new URL('../dist/catalogue.js', import.meta.url), 'utf8');
    expect(text.split('\n').filter((line) => line.startsWith('import '))).toEqual([]);
  });
});
