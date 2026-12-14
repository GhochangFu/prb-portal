// @vitest-environment jsdom
// R1-58: the menu mode of the portal header with user events (revamp §6.1 phone header, W7).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADDR, S, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { type DisplayChange, PortalShell } from '../src/shell/index.js';
import type { SiteSettings } from '../src/text/index.js';

afterEach(cleanup);

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: ADDR,
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

const USER = { name: S.candidate.name, registrationNo: S.registrationNumber };

function shell(options: { flow?: boolean; onDisplayChange?: (change: DisplayChange) => void }) {
  return (
    <PortalShell
      lang="en"
      path="/dashboard"
      display={{ theme: 'light', textSize: 100 }}
      settings={SETTINGS}
      lastUpdated="2026-12-07"
      user={options.flow === true ? undefined : USER}
      currentNav={options.flow === true ? undefined : 'dashboard'}
      flow={options.flow}
      onDisplayChange={options.onDisplayChange}
    >
      <h1>Page</h1>
    </PortalShell>
  );
}

function panelOf(toggle: HTMLElement): HTMLElement {
  const panel = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
  expect(panel).not.toBeNull();
  return panel as HTMLElement;
}

function pressed(names: readonly string[]): (string | null)[] {
  return names.map((name) => screen.getByRole('button', { name }).getAttribute('aria-pressed'));
}

const SIZES = ['A- Smaller text', 'A Normal text size', 'A+ Larger text'];
const THEMES = ['Standard', 'Dark', 'High contrast'];

describe('PortalHeader menu mode (R1-58)', () => {
  it('TC-R1-58-19 (unit) the menu holds the nav and the display controls, and shows the pressed state', () => {
    const spy = vi.fn<(change: DisplayChange) => void>();
    const { container } = render(shell({ onDisplayChange: spy }));
    const menu = screen.getByRole('button', { name: 'Menu' });
    const panel = panelOf(menu);
    expect(panel.classList.contains('rb-bar-panel')).toBe(true);
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(menu.hasAttribute('hidden')).toBe(false);

    const inside = [
      screen.getByRole('navigation', { name: 'Main' }),
      ...[...SIZES, ...THEMES].map((name) => screen.getByRole('button', { name })),
      screen.getByRole('link', { name: 'English' }),
      screen.getByRole('link', { name: 'বাংলা' }),
      container.querySelector('.rb-bar-user') as HTMLElement,
    ];
    for (const element of inside) expect(panel.contains(element)).toBe(true);

    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(panel.getAttribute('data-open')).toBe('true');

    for (let i = 1; i <= 2; i += 1) {
      const notCancelled = fireEvent.click(screen.getByRole('button', { name: 'A+ Larger text' }));
      expect(notCancelled).toBe(false);
      expect(spy).toHaveBeenCalledTimes(i);
      expect(spy).toHaveBeenLastCalledWith({ textSize: 120 });
      expect(pressed(SIZES)).toEqual(['false', 'false', 'true']);
    }
    fireEvent.click(screen.getByRole('button', { name: 'High contrast' }));
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenLastCalledWith({ theme: 'contrast' });
    expect(pressed(THEMES)).toEqual(['false', 'false', 'true']);

    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(panel.getAttribute('data-open')).toBe('false');
  });

  it('TC-R1-58-20 (unit) Escape closes the menu and returns the focus', () => {
    render(shell({}));
    const menu = screen.getByRole('button', { name: 'Menu' });
    const panel = panelOf(menu);
    const dashboard = screen.getByRole('link', { name: 'Dashboard' });

    fireEvent.click(menu);
    dashboard.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);

    // Escape on a closed menu does not move the focus.
    dashboard.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(dashboard);

    // Enter does not close an open menu.
    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(panel.getAttribute('data-open')).toBe('true');

    // The first focusable element after the button in document order is the first nav link.
    const focusable = [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, input:not([type="hidden"]), select, textarea',
      ),
    ];
    expect(focusable[focusable.indexOf(menu) + 1]).toBe(dashboard);
  });

  it('TC-R1-58-13 (b) (unit) the display toggle of a flow page opens the panel', () => {
    render(shell({ flow: true }));
    expect(screen.queryByRole('navigation')).toBeNull();
    const toggle = screen.getByRole('button', { name: 'Text size and contrast' });
    const panel = panelOf(toggle);
    expect(toggle.hasAttribute('hidden')).toBe(false);
    expect(panel.getAttribute('data-open')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    expect(panel.getAttribute('data-open')).toBe('true');
    screen.getByRole('button', { name: 'Dark' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(panel.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(toggle);
  });

  it('TC-R1-58-21 (unit) the server markup has no data-open and hidden toggles', () => {
    for (const flow of [false, true]) {
      const host = document.createElement('div');
      host.innerHTML = renderToStaticMarkup(shell({ flow }));
      const panel = host.querySelector('.rb-bar-panel');
      expect(panel).not.toBeNull();
      expect(panel?.hasAttribute('data-open')).toBe(false);
      const toggle = host.querySelector(flow ? 'button.rb-bar-toggle' : 'button.rb-menu-btn');
      expect(toggle?.hasAttribute('hidden')).toBe(true);
    }
  });
});
