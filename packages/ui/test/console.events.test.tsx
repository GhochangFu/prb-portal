// @vitest-environment jsdom
// The console shell with user events (Task 8).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CONSOLE_FUNCTIONS,
  ConsoleShell,
  DriveSwitch,
  type MenuSize,
} from '../src/console/index.js';
import { S } from '../src/fixtures/sample.js';
import type { DisplayChange } from '../src/shell/index.js';

afterEach(cleanup);

function renderShell(
  onDriveChange?: (driveId: string) => void,
  onDisplayChange?: (change: DisplayChange) => void,
) {
  return render(
    <ConsoleShell
      path="/dashboard"
      display={{ theme: 'light', textSize: 100 }}
      staff={S.staff}
      drives={S.drives}
      currentDrive="d-wbp-con-26"
      items={CONSOLE_FUNCTIONS.map((f) => f.key)}
      current="dashboard"
      onDriveChange={onDriveChange}
      onDisplayChange={onDisplayChange}
    >
      <h1>Dashboard</h1>
    </ConsoleShell>,
  );
}

describe('ConsoleShell with user events', () => {
  it('TC-R1-38-68 (drive) choosing a drive calls onDriveChange 1 time', () => {
    const spy = vi.fn<(driveId: string) => void>();
    renderShell(spy);
    const select = screen.getByLabelText<HTMLSelectElement>('Drive');
    expect(select.tagName.toLowerCase()).toBe('select');
    expect(select.value).toBe('d-wbp-con-26');

    fireEvent.change(select, { target: { value: 'd-kp-si-26' } });

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('d-kp-si-26');
    expect(select.value).toBe('d-kp-si-26');
    expect(select.selectedOptions[0]?.textContent).toBe('KP Sub-Inspector 2026 (sample)');
  });

  it('TC-R1-38-68 (drive) a drive switch without onChange keeps the choice', () => {
    render(<DriveSwitch drives={S.drives} current="d-kp-si-26" />);
    const select = screen.getByLabelText<HTMLSelectElement>('Drive');
    expect(select.value).toBe('d-kp-si-26');
    fireEvent.change(select, { target: { value: 'd-wbp-con-26' } });
    expect(select.value).toBe('d-wbp-con-26');
  });

  it('TC-R1-38-68 (display) the display buttons call onDisplayChange', () => {
    const spy = vi.fn<(change: DisplayChange) => void>();
    renderShell(undefined, spy);
    fireEvent.click(screen.getByRole('button', { name: 'Dark' }));
    expect(spy).toHaveBeenCalledWith({ theme: 'dark' });
    expect(screen.getByRole('button', { name: 'Dark' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('TC-R1-38-71 (menu) Menu opens the side navigation; Escape closes it', () => {
    renderShell();
    const menu = screen.getByRole('button', { name: 'Menu' });
    const nav = screen.getByRole('navigation', { name: 'Console' });
    const side = document.querySelector('.rb-console-side');
    expect(side?.contains(nav)).toBe(true);
    expect(menu.getAttribute('aria-controls')).toBe(side?.id);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(side?.getAttribute('data-open')).toBe('false');

    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(side?.getAttribute('data-open')).toBe('true');
    // The drawer takes the focus, and the rest of the page is inert.
    const close = screen.getByRole('button', { name: 'Close the menu' });
    expect(document.activeElement).toBe(close);
    const isInert = (selector: string): boolean =>
      document.querySelector(selector)?.closest('[inert]') !== null;
    for (const part of ['header', 'nav[aria-label="Menu groups"]', 'main', 'footer']) {
      expect(isInert(part), part).toBe(true);
    }
    expect(isInert('.rb-console-side')).toBe(false);

    const link = screen.getByRole('link', { name: 'Audit log' });
    link.focus();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(side?.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(menu);
    expect(document.querySelectorAll('[inert]')).toHaveLength(0);

    fireEvent.click(menu);
    fireEvent.click(close);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);

    // A wider window has no drawer: the page must not stay inert.
    fireEvent.click(menu);
    fireEvent(window, new Event('resize'));
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });

  it('TC-R1-161-09 the size button changes the menu in the page and tells the host', () => {
    const spy = vi.fn<(size: MenuSize) => void>();
    const { container } = render(
      <ConsoleShell
        path="/dashboard"
        display={{ theme: 'light', textSize: 100 }}
        staff={S.staff}
        items={['dashboard']}
        onMenuSizeChange={spy}
      >
        <h1>Dashboard</h1>
      </ConsoleShell>,
    );
    const root = container.querySelector('.rb-console');
    expect(root?.hasAttribute('data-menu')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Make the menu small' }));
    expect(root?.getAttribute('data-menu')).toBe('small');
    // The button that was pressed is hidden now: the focus is on the other one.
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Show the full menu' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show the full menu' }));
    expect(root?.getAttribute('data-menu')).toBe('full');
    expect(spy.mock.calls).toEqual([['small'], ['full']]);
  });

  it('TC-R1-161-10 Escape hides the name beside an icon until the pointer moves to another item', () => {
    const { container } = renderShell();
    const root = container.querySelector('.rb-console');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(root?.getAttribute('data-tips')).toBe('off');
    fireEvent.pointerOver(screen.getByRole('link', { name: 'Audit log' }));
    expect(root?.hasAttribute('data-tips')).toBe(false);
  });

  it('TC-R1-161-11 the display menu closes with Escape and with a press outside', () => {
    const { container } = renderShell();
    const menu = container.querySelector('details');
    const summary = container.querySelector('summary');
    if (menu === null || summary === null) throw new Error('no display menu');
    menu.open = true;
    screen.getByRole('button', { name: 'Dark' }).focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    menu.open = true;
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Dark' }));
    expect(menu.open).toBe(true);
    fireEvent.pointerDown(screen.getByRole('main'));
    expect(menu.open).toBe(false);
  });
});
