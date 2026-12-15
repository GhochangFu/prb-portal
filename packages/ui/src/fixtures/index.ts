import { consoleFixtures } from './console.js';
import { contentFixtures } from './content.js';
import { formFixtures } from './form.js';
import { frameFixtures } from './frame.js';
import { layoutFixtures } from './layout.js';
import { primitiveFixtures } from './primitives.js';
import { sampleFixtures } from './samples.js';
import { shellFixtures } from './shell.js';
import type { FixtureEntry, FixtureMap } from './types.js';

export type { FixtureEntry, FixtureMap, FixtureQuery } from './types.js';
export { ADDR, CONSOLE9, LA, S, STEPS, TEST_SETTINGS } from './sample.js';

/** The fixture maps in one map. A name that is in 2 maps throws. */
export function mergeFixtures(...maps: readonly FixtureMap[]): FixtureMap {
  const merged: Record<string, FixtureEntry> = {};
  for (const map of maps) {
    for (const [name, entry] of Object.entries(map)) {
      if (Object.hasOwn(merged, name)) throw new Error(`Duplicate fixture: ${name}`);
      merged[name] = entry;
    }
  }
  return merged;
}

/**
 * The fixtures of the gallery: one entry for each fixture name (49 names; the 7th map holds the
 * layout-A fixtures of R1-58, the 8th the samples of R1-60).
 */
export const fixtures: FixtureMap = mergeFixtures(
  primitiveFixtures,
  shellFixtures,
  frameFixtures,
  formFixtures,
  contentFixtures,
  consoleFixtures,
  layoutFixtures,
  sampleFixtures,
);
