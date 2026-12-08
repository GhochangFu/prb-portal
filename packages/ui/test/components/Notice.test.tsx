// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { Notice } from '../../src/content/index.js';
import { contentFixtures } from '../../src/fixtures/content.js';
import { Icon, type IconName } from '../../src/primitives/index.js';
import { fixtureQuery, markup, textOf } from '../support/content-dom.js';

const TONES = [
  ['info', 'info', 'status'],
  ['success', 'check', 'status'],
  ['warning', 'alert', 'status'],
  ['danger', 'alert', 'alert'],
  ['deadline', 'clock', 'status'],
] as const satisfies readonly (readonly [string, IconName, string])[];

describe('Notice', () => {
  for (const [tone, icon, role] of TONES) {
    it(`TC-R1-38-64 (a) ${tone}: the classes, the icon first, role ${role}`, () => {
      const host = markup(
        <Notice tone={tone} title="Last date for fee payment: 15 January 2027" announce>
          Applications without the fee will not be considered.
        </Notice>,
      );
      const notice = host.firstElementChild;
      expect(notice?.tagName).toBe('DIV');
      expect(notice?.getAttribute('class')).toBe(`rb-notice rb-notice-${tone}`);
      expect(notice?.getAttribute('role')).toBe(role);
      const first = notice?.firstElementChild;
      expect(first?.outerHTML).toBe(markup(<Icon name={icon} />).innerHTML);
      expect(first?.getAttribute('aria-hidden')).toBe('true');
      const body = first?.nextElementSibling;
      expect(textOf(body?.querySelector('.rb-notice-title'))).toBe(
        'Last date for fee payment: 15 January 2027',
      );
      expect(textOf(body)).toContain('Applications without the fee will not be considered.');
    });
  }

  it('TC-R1-38-64 (b) without announce: no role attribute', () => {
    const host = markup(
      <Notice tone="info" announce={false}>
        Download your admit card from Admit cards.
      </Notice>,
    );
    expect(host.querySelector('[role]')).toBeNull();
    expect(
      markup(<Notice tone="danger">Payment failed.</Notice>).querySelector('[role]'),
    ).toBeNull();
    // No title: no title paragraph.
    expect(host.querySelector('.rb-notice-title')).toBeNull();
    expect(textOf(host.querySelector('.rb-notice p'))).toBe(
      'Download your admit card from Admit cards.',
    );
  });

  it('TC-R1-38-64 (fixture) the notice fixture has the 5 tones', () => {
    const host = markup(contentFixtures.notice?.render(fixtureQuery()) ?? null);
    for (const [tone] of TONES) {
      expect(host.querySelector(`.rb-notice.rb-notice-${tone}`)).not.toBeNull();
    }
  });
});
