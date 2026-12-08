import { describe, expect, it } from 'vitest';
import { buildCandidates } from './build-candidates.js';
import type { CandidateSource } from './build-candidates.js';
import { committedWith, expectResult } from './committed.js';
import { DRIVE_CODE, EXAMS } from './tables/base.js';
import { FEE_CASES, TABLE_77 } from './tables/fee.js';

/** The e-Sahaj charge of each drive (doc 07 §2: Rs. 23). */
const ESAHAJ_CHARGE = 2300;

function byId(candidates: readonly CandidateSource[], id: string): CandidateSource {
  const candidate = candidates.find((entry) => entry.id === id);
  if (candidate === undefined) {
    throw new Error(`no candidate ${id}`);
  }
  return candidate;
}

describe('TC-R1-10-77 the fee of each category and channel', () => {
  it('TC-R1-10-77 the fee of each category and channel (Table 77)', () => {
    expect(TABLE_77).toHaveLength(8);
    for (const exam of EXAMS) {
      const code = DRIVE_CODE[exam];
      const prefix = `c${String(exam)}-77-`;
      const candidates = committedWith(code, prefix);
      expect(candidates).toStrictEqual(
        buildCandidates(code).filter((candidate) => candidate.id.startsWith(prefix)),
      );
      const cases = FEE_CASES.filter((entry) => entry.exam === exam);
      expect(candidates.map((candidate) => candidate.id)).toStrictEqual(
        cases.map((entry) => `${prefix}${entry.key}`),
      );
      for (const entry of cases) {
        const candidate = byId(candidates, `${prefix}${entry.key}`);
        const result = expectResult(code, candidate);
        const row = TABLE_77.find(
          (item) => item.exam === exam && item.categories.includes(entry.category),
        );
        expect(row, candidate.id).toBeDefined();
        expect(result.fee, candidate.id).toStrictEqual({
          rowId: row?.rowId,
          online: row?.online,
          esahaj: row?.esahaj,
        });
        // The online total has no e-Sahaj charge; the e-Sahaj total adds 2300 paise.
        expect(row?.online, candidate.id).toBe(
          (row?.applicationFee ?? 0) + (row?.processingCharge ?? 0),
        );
        expect(row?.esahaj, candidate.id).toBe((row?.online ?? 0) + ESAHAJ_CHARGE);
        expect(result.overall, candidate.id).toBe('eligible');
        expect(result.bandId, candidate.id).toBe(entry.bandId);
      }
      // The fee does not change with gender, domicile, service group or departmental.
      const g36 = expectResult(code, byId(candidates, `${prefix}g-36`)).fee;
      expect(expectResult(code, byId(candidates, `${prefix}g-10`)).fee).toStrictEqual(g36);
      expect(expectResult(code, byId(candidates, `${prefix}g-relaxed`)).fee).toStrictEqual(g36);
      const relaxed = byId(candidates, `${prefix}g-relaxed`).values;
      expect(relaxed.gender).toBe('T');
      if (exam === 32 || exam === 34) {
        expect([relaxed.service_group, relaxed.service_years]).toStrictEqual(['E', 5]);
      } else {
        expect(relaxed.departmental).toBe(true);
      }
    }
  });
});
