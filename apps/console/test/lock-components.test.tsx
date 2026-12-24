// The components of the staff lock (R1-116), rendered on the server with no browser.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LockDrives } from '../components/contact/LockDrives.js';
import { LockForm } from '../components/contact/LockForm.js';
import { LockState } from '../components/contact/LockState.js';
import { LOCK_TEXT } from '../lib/messages.js';

const CANDIDATE = '0b7f3c1e-2d4a-4b5c-8d6e-7f8091a2b3c4';
const LOCK = {
  lockedAt: '2026-12-28T06:30:00.000Z',
  lockedByName: 'ANITA ROY',
  reason: '<b>হারানো</b> ফোন',
};

describe('the staff lock components', () => {
  it('TC-R1-116-43 (component) the state has the time in IST, the name and the reason as text', () => {
    const html = renderToStaticMarkup(<LockState lock={LOCK} />);
    expect(html).toContain('Locked');
    expect(html).toContain('28 Dec 2026, 12:00 IST');
    expect(html).toContain('ANITA ROY');
    expect(html).toContain('&lt;b&gt;হারানো&lt;/b&gt; ফোন');
    expect(html).not.toContain('<b>');
    const free = renderToStaticMarkup(<LockState lock={null} />);
    expect(free).toContain('Not locked');
    expect(free).not.toContain(LOCK_TEXT.lockedBy);
  });

  it('TC-R1-116-47 (component) the warning names each drive and its end, and no drive gives no warning', () => {
    const drives = [
      { driveCode: 'kpsi26', name: 'KP SI 2026', closesAt: '2026-12-28T16:30:00.000Z' },
    ];
    const html = renderToStaticMarkup(<LockDrives drives={drives} />);
    expect(html).toContain('KP SI 2026: closes 28 Dec 2026, 22:00 IST');
    expect(html).toContain('A candidate with a locked account cannot submit an application');
    expect(renderToStaticMarkup(<LockDrives drives={[]} />)).toBe('');
  });

  it('TC-R1-116-44 (component) with no script the button is disabled, and the 2 forms have their words', () => {
    for (const action of ['lock', 'unlock'] as const) {
      const html = renderToStaticMarkup(
        <LockForm candidateId={CANDIDATE} action={action} token="t" />,
      );
      expect(html).toContain('method="post"');
      expect(html).toMatch(/<button[^>]*disabled/);
      expect(html).toContain(LOCK_TEXT[action].submit);
      expect(html).toContain(LOCK_TEXT[action].confirmLabel);
    }
  });
});
