import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateApplication, parseRuleConfig } from '../src/index.js';
import { BENGALI_DIGIT, runVector, walkResult } from './support/vector-checks.js';
import type { Engine } from './support/vector-checks.js';
import { VECTORS } from './support/vector-source.js';
import { VECTOR_COUNT, V_TEST_CASES, loadVectors, vectorFiles } from './support/vectors.js';

const engine: Engine = { parseRuleConfig, evaluateApplication };
const vectors = loadVectors();
const VECTOR_DIR = fileURLToPath(new URL('../test-vectors/', import.meta.url));
const TEST_CASES = fileURLToPath(
  new URL('../../../docs/superpowers/plans/items/R1-09-rule-engine.test-cases.md', import.meta.url),
);

/** The IDs of the rows of the test-case file whose last cell ends with the mark **[V]**. */
function markedTestCases(): string[] {
  const ids: string[] = [];
  for (const line of readFileSync(TEST_CASES, 'utf8').split('\n')) {
    const match = /^\| (TC-R1-09-[0-9]{2}) \|/.exec(line);
    const cells = line.split('|').map((cell) => cell.trim());
    const last = cells[cells.length - 2] ?? '';
    if (match?.[1] !== undefined && last.endsWith('**[V]**')) {
      ids.push(match[1]);
    }
  }
  return ids;
}

describe('TC-R1-09-66 the vector files', () => {
  it('TC-R1-09-66 the vector files are complete', () => {
    console.log(`vectors: ${String(vectors.length)}`);
    expect(vectors.length).toBeGreaterThan(0);
    expect(vectors).toHaveLength(VECTORS.length);
    expect(vectors).toHaveLength(VECTOR_COUNT);
    const files = existsSync(VECTOR_DIR)
      ? readdirSync(VECTOR_DIR).filter((name) => name.endsWith('.json'))
      : [];
    expect(files).toHaveLength(Object.keys(vectorFiles()).length);
    // Each file has 1 vector or more, and all its vectors have the test case of the file name.
    for (const [path, text] of Object.entries(vectorFiles())) {
      const name = /tc-([0-9]{2})\.json$/.exec(path);
      expect(name, path).not.toBeNull();
      const list = JSON.parse(text) as { tc: unknown }[];
      expect(list.length, path).toBeGreaterThan(0);
      for (const vector of list) {
        expect(vector.tc, path).toBe(`TC-R1-09-${name?.[1] ?? ''}`);
      }
    }
    const ids = vectors.map((vector) => vector.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const vector of vectors) {
      expect(typeof vector.id).toBe('string');
      expect(vector.tc).toMatch(/^TC-R1-09-[0-9]{2}$/);
    }
    for (const tc of V_TEST_CASES) {
      expect(vectors.filter((vector) => vector.tc === tc).length, tc).toBeGreaterThan(0);
    }
    expect([...V_TEST_CASES]).toEqual(markedTestCases());
    expect(vectors).toEqual(VECTORS);
  });

  it.each(vectors)('TC-R1-09-66 $id', (vector) => {
    expect(runVector(engine, vector)).toEqual(vector.expected);
  });
});

describe('TC-R1-09-40 a result carries no display text', () => {
  it('TC-R1-09-40 a result carries no display text', () => {
    const withResult = vectors.filter((vector) => 'result' in vector.expected);
    expect(withResult.length).toBeGreaterThan(0);
    for (const vector of withResult) {
      const result = runVector(engine, vector).result as { fee?: unknown };
      expect(result).toBeDefined();
      walkResult(result, (key, value) => {
        expect(['label', 'message', 'text', 'title'], vector.id).not.toContain(key);
        expect(value instanceof Date, vector.id).toBe(false);
        if (typeof value === 'string') {
          expect(value, vector.id).toMatch(/^[A-Za-z0-9_.\-[\]]+$/);
          expect(value, vector.id).not.toMatch(BENGALI_DIGIT);
        }
        if (typeof value === 'number') {
          expect(Number.isFinite(value), vector.id).toBe(true);
        }
      });
      walkResult(result.fee, (_key, value) => {
        if (typeof value === 'number') {
          expect(Number.isSafeInteger(value), vector.id).toBe(true);
        }
      });
    }
  });
});
