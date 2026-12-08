/**
 * Reads the vector files. This file uses no Node API: the browser tests of Task 8 import it too.
 */

/** 1 test vector: a configuration, candidate values and the expected results, written by hand. */
export interface Vector {
  id: string;
  tc: string;
  config: unknown;
  values: unknown;
  expected: { parse: unknown; result?: unknown };
}

/** The number of vectors in the vector files. The Node tests and the browser tests check it. */
export const VECTOR_COUNT = 172;

/** The test cases with the mark **[V]** in the test-case file. Each has 1 vector or more. */
export const V_TEST_CASES: readonly string[] = [
  'TC-R1-09-01',
  'TC-R1-09-02',
  'TC-R1-09-04',
  'TC-R1-09-06',
  'TC-R1-09-12',
  'TC-R1-09-14',
  'TC-R1-09-18',
  'TC-R1-09-23',
  'TC-R1-09-24',
  'TC-R1-09-25',
  'TC-R1-09-27',
  'TC-R1-09-28',
  'TC-R1-09-29',
  'TC-R1-09-30',
  'TC-R1-09-32',
  'TC-R1-09-33',
  'TC-R1-09-34',
  'TC-R1-09-35',
  'TC-R1-09-37',
  'TC-R1-09-39',
  'TC-R1-09-41',
  'TC-R1-09-42',
  'TC-R1-09-43',
  'TC-R1-09-44',
  'TC-R1-09-45',
  'TC-R1-09-46',
  'TC-R1-09-47',
  'TC-R1-09-48',
  'TC-R1-09-49',
  'TC-R1-09-50',
  'TC-R1-09-51',
  'TC-R1-09-52',
  'TC-R1-09-53',
  'TC-R1-09-70',
  'TC-R1-09-55',
  'TC-R1-09-56',
  'TC-R1-09-57',
  'TC-R1-09-58',
  'TC-R1-09-59',
  'TC-R1-09-60',
  'TC-R1-09-69',
];

/** The text of each vector file, by its path. Vite reads the files when it loads this module. */
export function vectorFiles(): Record<string, string> {
  return import.meta.glob('../../test-vectors/*.json', {
    query: '?raw',
    import: 'default',
    eager: true,
  });
}

/** All vectors: the files sorted by name, then the vectors in the order of each file. */
export function loadVectors(): Vector[] {
  const files = vectorFiles();
  const names = Object.keys(files).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const vectors: Vector[] = [];
  for (const name of names) {
    const list = JSON.parse(files[name] ?? '[]') as Vector[];
    vectors.push(...list);
  }
  return vectors;
}
