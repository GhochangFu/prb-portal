// @vitest-environment jsdom
// The portal shell with user events (Task 4, TC-R1-38-24).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ADDR, TEST_SETTINGS } from '../src/fixtures/sample.js';
import { type DisplayChange, PortalShell, UtilityBar } from '../src/shell/index.js';
import type { SiteSettings } from '../src/text/index.js';

afterEach(cleanup);

const SETTINGS: SiteSettings = {
  address: ADDR,
  addressBn: 'ঠিকানা',
  helpline: TEST_SETTINGS.helpline,
  hours: '',
  email: TEST_SETTINGS.email,
};

function renderShell(onDisplayChange?: (change: DisplayChange) => void) {
  return render(
    <PortalShell
      lang="en"
      path="/"
      display={{ theme: 'light', textSize: 100 }}
      settings={SETTINGS}
      lastUpdated="2026-12-07"
      currentNav="home"
      onDisplayChange={onDisplayChange}
    >
      <h1>Home</h1>
    </PortalShell>,
  );
}

function pressed(names: readonly string[]): (string | null)[] {
  return names.map((name) => screen.getByRole('button', { name }).getAttribute('aria-pressed'));
}

describe('PortalShell with user events', () => {
  it('TC-R1-38-24 the phone menu, the display settings and the pressed state', () => {
    const spy = vi.fn<(change: DisplayChange) => void>();
    renderShell(spy);
    const menu = screen.getByRole('button', { name: 'Menu' });
    // R1-58: the menu panel holds the navigation and the display settings.
    const nav = document.getElementById(menu.getAttribute('aria-controls') ?? '');
    expect(nav?.classList.contains('rb-bar-panel')).toBe(true);
    expect(nav?.contains(screen.getByRole('navigation', { name: 'Main' }))).toBe(true);

    // The Menu button has the icon before the text.
    const svg = menu.firstElementChild;
    expect(svg?.tagName.toLowerCase()).toBe('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(menu.textContent).toBe('Menu');

    // (1) Open.
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(nav?.getAttribute('data-open')).toBe('true');

    // (2) Close.
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(nav?.getAttribute('data-open')).toBe('false');

    // (3) Open, then Escape: closed, and the focus is on the Menu button.
    fireEvent.click(menu);
    expect(nav?.getAttribute('data-open')).toBe('true');
    screen.getByRole('link', { name: 'Home' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(nav?.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(menu);

    // Escape on a closed menu does not move the focus; another key does not close it.
    const skip = screen.getByRole('link', { name: 'Skip to main content' });
    skip.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(document.activeElement).toBe(skip);
    fireEvent.click(menu);
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(nav?.getAttribute('data-open')).toBe('true');
    fireEvent.click(menu);

    // (4) The display toggle of the utility bar: see the next test (R1-58: the portal header has
    // the display settings in the menu panel).

    // (5) A+ 2 times: one call for each click; the click does not submit the form.
    const sizes = ['A- Smaller text', 'A Normal text size', 'A+ Larger text'];
    for (let i = 1; i <= 2; i += 1) {
      const notCancelled = fireEvent.click(screen.getByRole('button', { name: 'A+ Larger text' }));
      expect(notCancelled).toBe(false);
      expect(spy).toHaveBeenCalledTimes(i);
      expect(spy).toHaveBeenLastCalledWith({ textSize: 120 });
      expect(pressed(sizes)).toEqual(['false', 'false', 'true']);
    }

    // (6) High contrast.
    fireEvent.click(screen.getByRole('button', { name: 'High contrast' }));
    expect(spy).toHaveBeenCalledTimes(3);
    expect(spy).toHaveBeenLastCalledWith({ theme: 'contrast' });
    expect(pressed(['Standard', 'Dark', 'High contrast'])).toEqual(['false', 'false', 'true']);
    expect(pressed(sizes)).toEqual(['false', 'false', 'true']);
  });

  it('TC-R1-38-24 (4) the display toggle of the utility bar opens the display settings', () => {
    render(<UtilityBar lang="en" path="/" theme="light" textSize={100} />);
    const toggle = screen.getByRole('button', { name: 'Text size and contrast' });
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    const form = document.getElementById(toggle.getAttribute('aria-controls') ?? '');
    expect(form?.getAttribute('data-open')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(form?.getAttribute('data-open')).toBe('false');
  });

  it('TC-R1-38-24 without onDisplayChange a click on A+ submits the form', () => {
    render(<UtilityBar lang="en" path="/profile" theme="light" textSize={100} />);
    const submitted: { size: string | null; returnTo: string | null }[] = [];
    const larger = screen.getByRole('button', { name: 'A+ Larger text' });
    const form = larger.closest('form');
    expect(form).not.toBeNull();
    form?.addEventListener('submit', (event) => {
      // jsdom cannot navigate: stop it here, after the check that the click was not prevented.
      event.preventDefault();
      const data = new FormData(form, event.submitter);
      submitted.push({
        size: data.get('size') as string | null,
        returnTo: data.get('returnTo') as string | null,
      });
    });
    const notCancelled = fireEvent.click(larger);
    expect(notCancelled).toBe(true);
    expect(submitted).toEqual([{ size: '120', returnTo: '/profile' }]);
    // The pressed state comes from the server after the 303; the component does not change it.
    expect(pressed(['A- Smaller text', 'A Normal text size', 'A+ Larger text'])).toEqual([
      'false',
      'true',
      'false',
    ]);
  });
});
