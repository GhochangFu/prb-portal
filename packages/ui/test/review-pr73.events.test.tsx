// @vitest-environment jsdom
// R1-58, review of PR #73 by the owner (2026-12-14), minor findings 2 and 3: the Escape listeners
// of the header menu and of the stepper list act only for their own focus and not on an Escape
// that another part of the page has handled; the open menu closes when the screen gets the full bar.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADDR, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { HorizontalStepper, type StepperStep } from '../src/layout/index.js';
import { PortalShell } from '../src/shell/index.js';
import type { SiteSettings, TextSize } from '../src/text/index.js';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: ADDR,
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

function shell(textSize: TextSize = 100) {
  return (
    <PortalShell
      lang="en"
      path="/dashboard"
      display={{ theme: 'light', textSize }}
      settings={SETTINGS}
      lastUpdated="2026-12-07"
      user={{ name: S.candidate.name, registrationNo: S.registrationNumber }}
      currentNav="dashboard"
    >
      <h1>Page</h1>
      <button type="button">Outside</button>
    </PortalShell>
  );
}

const STEPS: StepperStep[] = [
  { name: 'Personal', state: 'completed', href: '#1' },
  { name: 'Service', state: 'inProgress', current: true },
  { name: 'Contact', state: 'notStarted' },
];

/** An Escape from the element; `handled`: a listener of the element calls preventDefault. */
function escapeFrom(element: HTMLElement, handled: boolean): void {
  const stop = (event: Event): void => {
    event.preventDefault();
  };
  if (handled) element.addEventListener('keydown', stop);
  act(() => {
    element.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  });
  element.removeEventListener('keydown', stop);
}

describe('minor finding 2: the Escape listeners (review of #73)', () => {
  it('the header menu ignores an Escape that is handled or that comes from outside', () => {
    render(shell());
    const menu = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(menu.getAttribute('aria-controls') ?? '') as HTMLElement;
    const outside = screen.getByRole('button', { name: 'Outside' });
    const dashboard = screen.getByRole('link', { name: 'Dashboard' });
    fireEvent.click(menu);
    expect(panel.getAttribute('data-open')).toBe('true');

    // The focus is outside the panel and its toggle: the menu stays open, the focus stays.
    outside.focus();
    escapeFrom(outside, false);
    expect(panel.getAttribute('data-open')).toBe('true');
    expect(document.activeElement).toBe(outside);

    // Another handler took the Escape (defaultPrevented).
    dashboard.focus();
    escapeFrom(dashboard, true);
    expect(panel.getAttribute('data-open')).toBe('true');
    expect(document.activeElement).toBe(dashboard);

    // The focus on the toggle: Escape closes the menu.
    menu.focus();
    escapeFrom(menu, false);
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  it('the stepper list ignores an Escape that is handled or that comes from outside', () => {
    render(
      <>
        <HorizontalStepper lang="en" steps={STEPS} />
        <button type="button">Outside</button>
      </>,
    );
    const button = screen.getByRole('button', { name: 'All steps' });
    const list = document.getElementById(button.getAttribute('aria-controls') ?? '') as HTMLElement;
    const outside = screen.getByRole('button', { name: 'Outside' });
    fireEvent.click(button);
    expect(list.getAttribute('data-open')).toBe('true');

    outside.focus();
    escapeFrom(outside, false);
    expect(list.getAttribute('data-open')).toBe('true');
    expect(document.activeElement).toBe(outside);

    const link = screen.getByRole('link', { name: /Personal/ });
    link.focus();
    escapeFrom(link, true);
    expect(list.getAttribute('data-open')).toBe('true');

    escapeFrom(link, false);
    expect(list.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(button);
  });
});

interface FakeQuery {
  media: string;
  matches: boolean;
  listeners: ((event: { matches: boolean }) => void)[];
}

function stubMatchMedia(): FakeQuery[] {
  const queries: FakeQuery[] = [];
  vi.stubGlobal('matchMedia', (media: string) => {
    const query: FakeQuery = { media, matches: false, listeners: [] };
    queries.push(query);
    return {
      get matches() {
        return query.matches;
      },
      media,
      addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
        query.listeners.push(listener);
      },
      removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) => {
        query.listeners = query.listeners.filter((one) => one !== listener);
      },
    };
  });
  return queries;
}

function change(query: FakeQuery, matches: boolean): void {
  query.matches = matches;
  act(() => {
    for (const listener of [...query.listeners]) listener({ matches });
  });
}

describe('minor finding 3: the menu closes at the full-bar width (review of #73)', () => {
  it('a resize to the full bar closes the open menu (text size 100: 64em)', () => {
    const queries = stubMatchMedia();
    render(shell(100));
    const menu = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(menu.getAttribute('aria-controls') ?? '') as HTMLElement;
    fireEvent.click(menu);
    expect(panel.getAttribute('data-open')).toBe('true');
    const full = queries.filter((query) => query.media === '(width >= 64em)');
    expect(full.length).toBeGreaterThan(0);
    const live = full.find((query) => query.listeners.length > 0);
    expect(live).toBeDefined();
    change(live as FakeQuery, true);
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });

  it('with A+ the full bar starts at 76.8em', () => {
    const queries = stubMatchMedia();
    render(shell(120));
    const menu = screen.getByRole('button', { name: 'Menu' });
    const panel = document.getElementById(menu.getAttribute('aria-controls') ?? '') as HTMLElement;
    fireEvent.click(menu);
    const live = queries.find(
      (query) => query.media === '(width >= 76.8em)' && query.listeners.length > 0,
    );
    expect(live).toBeDefined();
    change(live as FakeQuery, true);
    expect(panel.getAttribute('data-open')).toBe('false');
  });
});
