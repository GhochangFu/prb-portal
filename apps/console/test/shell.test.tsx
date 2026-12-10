import { ConsoleShell, type DisplaySettings } from '@prb/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { roleLabel } from '../lib/navigation.js';

const DISPLAY: DisplaySettings = { theme: 'light', textSize: 100 };

describe('console shell values', () => {
  it('TC-R1-24-37 gives a word for each role, and marks only the current function', () => {
    expect(['super_admin', 'prb_admin', 'prb_user', 'vle_operator'].map(roleLabel)).toEqual([
      'Super admin',
      'PRB admin',
      'PRB user',
      'VLE operator',
    ]);
    expect(() => roleLabel('x')).toThrow();
    expect(() => roleLabel('toString')).toThrow();

    const html = renderToStaticMarkup(
      <ConsoleShell
        path="/dashboard"
        display={DISPLAY}
        staff={{ name: 'ANITA ROY', role: roleLabel('prb_admin') }}
        items={['dashboard']}
        current="dashboard"
      >
        <h1>Dashboard</h1>
      </ConsoleShell>,
    );
    expect(html).toMatch(/<a href="\/dashboard" aria-current="page">Dashboard<\/a>/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).toContain('PRB admin');
  });
});
