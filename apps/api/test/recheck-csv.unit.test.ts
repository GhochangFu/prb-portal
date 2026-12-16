// R1-55: the lines and the file names of the CSV file of a full re-check list. The text cells keep
// the cell rule of R1-28 (formula rule, then RFC 4180); the 3 integer columns are plain integer
// text with no leading ' (lead decision L1). The formula rule is in 1 file only (lead decision L5).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { RecheckExportItem } from '@prb/drive-config/publish';
import { describe, expect, it } from 'vitest';
import {
  recheckCsvLine,
  recheckCsvStart,
  recheckExportFileName,
} from '../src/drive-publish/recheck-csv.js';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

function item(values: Partial<RecheckExportItem>): RecheckExportItem {
  return {
    applicationId: 'A-0001',
    status: 'submitted',
    channel: null,
    ageResult: null,
    failedRules: [],
    oldFeePaise: null,
    oldFeeCode: null,
    newFeePaise: null,
    newFeeCode: null,
    differencePaise: null,
    ...values,
  };
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

describe('the CSV file of a re-check list', () => {
  it('TC-R1-55-01 the file start, the lines and the file names of the re-check CSV', () => {
    const notEligibleStart = Buffer.from(recheckCsvStart('not_eligible'));
    expect([...notEligibleStart.subarray(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
    expect(notEligibleStart.subarray(3).toString('utf8')).toBe(
      'application_id,status,age_result,failed_rules\r\n',
    );
    const feeStart = Buffer.from(recheckCsvStart('fee_changes'));
    expect([...feeStart.subarray(0, 3)]).toStrictEqual([0xef, 0xbb, 0xbf]);
    expect(feeStart.subarray(3).toString('utf8')).toBe(
      'application_id,status,channel,old_fee_paise,old_fee_code,new_fee_paise,new_fee_code,difference_paise\r\n',
    );

    expect(
      recheckCsvLine(
        'not_eligible',
        item({
          applicationId: 'A-0003',
          ageResult: 'over_age',
          failedRules: ['age', 'domicile_ur'],
        }),
      ),
    ).toBe('A-0003,submitted,over_age,age;domicile_ur\r\n');
    expect(
      recheckCsvLine(
        'not_eligible',
        item({ applicationId: 'A-0009', status: 'draft', ageResult: 'unknown' }),
      ),
    ).toBe('A-0009,draft,unknown,\r\n');
    expect(
      recheckCsvLine(
        'fee_changes',
        item({
          channel: 'online',
          oldFeePaise: '17000',
          newFeePaise: '18000',
          differencePaise: '1000',
        }),
      ),
    ).toBe('A-0001,submitted,online,17000,,18000,,1000\r\n');
    expect(
      recheckCsvLine(
        'fee_changes',
        item({
          applicationId: 'A-0002',
          channel: 'online',
          oldFeePaise: '2000',
          newFeeCode: 'no_fee_rule',
        }),
      ),
    ).toBe('A-0002,submitted,online,2000,,,no_fee_rule,\r\n');
    expect(
      recheckCsvLine(
        'fee_changes',
        item({
          applicationId: 'A-0003',
          channel: 'online',
          oldFeePaise: '17000',
          newFeePaise: '16000',
          differencePaise: '-1000',
        }),
      ),
    ).toBe('A-0003,submitted,online,17000,,16000,,-1000\r\n');

    expect(recheckExportFileName('kp_cons_2024', 2, 'not_eligible')).toBe(
      'recheck-kp_cons_2024-v2-not-eligible.csv',
    );
    expect(recheckExportFileName('kp_cons_2024', 2, 'fee_changes')).toBe(
      'recheck-kp_cons_2024-v2-fee-changes.csv',
    );

    // The text columns keep the R1-28 rule.
    expect(recheckCsvLine('not_eligible', item({ applicationId: '-A1' }))).toBe(
      "'-A1,submitted,,\r\n",
    );
    expect(
      recheckCsvLine(
        'not_eligible',
        item({ ageResult: '=HYPERLINK("http://evil.example","x")', failedRules: ['@x', '+y'] }),
      ),
    ).toBe(`A-0001,submitted,"'=HYPERLINK(""http://evil.example"",""x"")",'@x;+y\r\n`);
    expect(
      recheckCsvLine(
        'fee_changes',
        item({
          channel: 'esahaj',
          oldFeePaise: '19300',
          oldFeeCode: 'a,"b"',
          newFeeCode: '＝1',
          differencePaise: '=1+1',
        }),
      ),
    ).toBe(`A-0001,submitted,esahaj,19300,"a,""b""",,'＝1,'=1+1\r\n`);

    // The formula rule is in 1 file only, and the re-check CSV uses it.
    const withRule = sourceFiles(SRC)
      .filter((file) => /FORMULA_START\s*=\s*new Set/.test(readFileSync(file, 'utf8')))
      .map((file) => relative(SRC, file).split('\\').join('/'));
    expect(withRule).toStrictEqual(['common/csv.ts']);
    const recheckCsv = readFileSync(join(SRC, 'drive-publish', 'recheck-csv.ts'), 'utf8');
    expect(recheckCsv).toMatch(/import \{[^}]*\bcsvCell\b[^}]*\} from '\.\.\/common\/csv\.js'/);
  });
});
