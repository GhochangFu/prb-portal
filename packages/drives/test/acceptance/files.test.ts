import { describe, expect, it } from 'vitest';
import { loadDriveConfig, parseOpenPoints } from '../../src/index.js';
import type { OpenPoint } from '../../src/index.js';
import { driveBytes, drivePath, rootBytes } from '../support/files.js';

const DRIVE_CODES = ['kp_si_2023', 'kp_cons_2024', 'wbp_si_2024', 'wbp_cons_2024'];

function openPoints(): OpenPoint[] {
  const result = parseOpenPoints(rootBytes('open-points.json'));
  if (!result.ok) {
    throw new Error(JSON.stringify(result.errors));
  }
  return result.points;
}

describe('TC-R1-10-36 the committed folder drives/', () => {
  it.each(DRIVE_CODES)(
    'TC-R1-10-36 (files) drives/ has the 4 drive folders and open-points.json (%s)',
    (code) => {
      const result = loadDriveConfig(driveBytes(code), drivePath(code));
      expect(result.ok ? [] : result.errors).toStrictEqual([]);
      expect(result.ok).toBe(true);
    },
  );

  it('TC-R1-10-36 (open points) open-points.json holds exactly O1 to O19', () => {
    expect(parseOpenPoints(rootBytes('open-points.json'))).toMatchObject({ ok: true });
    const points = openPoints();
    expect(points.map((point) => point.id)).toStrictEqual(
      Array.from({ length: 19 }, (_, index) => `O${String(index + 1)}`),
    );
    for (const point of points) {
      expect(point.source, point.id).toMatch(/doc 07 §|R1-09/);
      expect(point.drives.length, point.id).toBeGreaterThan(0);
      for (const drive of point.drives) {
        expect(DRIVE_CODES, `${point.id}: ${drive}`).toContain(drive);
      }
      expect(point.options.length, point.id).toBeGreaterThanOrEqual(2);
      expect(point.recommendation.trim(), point.id).not.toBe('');
      expect(point.question.trim(), point.id).not.toBe('');
      expect(point.current.trim(), point.id).not.toBe('');
    }
    expect(points.find((point) => point.id === 'O8')?.current).toContain('R1-22');
  });
});
