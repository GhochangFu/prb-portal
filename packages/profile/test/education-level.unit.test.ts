// The education level of a submitted application (R1-16, design §6.3): the highest level of the
// education list of the profile, by its code.
import { describe, expect, it } from 'vitest';
import { highestEducationLevel } from '../src/rules/index.js';

const item = (level: string) => ({ level });

describe('highestEducationLevel', () => {
  it('R1-16 P6 the highest level of the list, else null', () => {
    expect(highestEducationLevel([])).toBeNull();
    expect(highestEducationLevel([item('madhyamik')])).toBe('madhyamik');
    expect(highestEducationLevel([item('madhyamik'), item('higher_secondary')])).toBe(
      'higher_secondary',
    );
    expect(
      highestEducationLevel([item('post_graduation'), item('madhyamik'), item('graduation')]),
    ).toBe('post_graduation');
    expect(highestEducationLevel([item('graduation'), item('other')])).toBe('graduation');
    // other is below each named level; alone it is the level.
    expect(highestEducationLevel([item('other'), item('other')])).toBe('other');
  });
});
