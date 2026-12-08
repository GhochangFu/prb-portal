// @vitest-environment jsdom
// The console shell with user events (Task 8).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONSOLE_FUNCTIONS, ConsoleShell, DriveSwitch } from '../src/console/index.js';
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
    expect(menu.getAttribute('aria-controls')).toBe(nav.id);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(nav.getAttribute('data-open')).toBe('false');

    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    expect(nav.getAttribute('data-open')).toBe('true');

    const link = screen.getByRole('link', { name: 'Audit log' });
    link.focus();
    fireEvent.keyDown(document, { key: 'Enter' });
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(nav.getAttribute('data-open')).toBe('false');
    expect(document.activeElement).toBe(menu);

    fireEvent.click(menu);
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });
});
