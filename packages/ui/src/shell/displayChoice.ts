/**
 * The text-size and theme buttons that the utility bar (console) and the portal header share:
 * the 2 button tables and the click handler. With `onDisplayChange` the click changes the
 * settings in the page; without it the browser submits the display form (no JavaScript).
 */
import { type MouseEvent, useState } from 'react';
import type { DisplaySettings, TextSize, Theme } from '../text/display.js';
import type { MessageKey } from '../text/i18n.js';

export type DisplayChange = { theme: Theme } | { textSize: TextSize };

export const SIZES: readonly { value: TextSize; text: MessageKey; label: MessageKey }[] = [
  { value: 90, text: 'shell.textSmaller', label: 'shell.textSmallerLabel' },
  { value: 100, text: 'shell.textNormal', label: 'shell.textNormalLabel' },
  { value: 120, text: 'shell.textLarger', label: 'shell.textLargerLabel' },
];

export const THEME_BUTTONS: readonly { value: Theme; text: MessageKey }[] = [
  { value: 'light', text: 'shell.themeLight' },
  { value: 'dark', text: 'shell.themeDark' },
  { value: 'contrast', text: 'shell.themeContrast' },
];

export type ChooseDisplay = (event: MouseEvent<HTMLButtonElement>, change: DisplayChange) => void;

/** The settings the buttons show as pressed, and the click handler that changes them. */
export function useDisplayChoice(
  initial: DisplaySettings,
  onDisplayChange: ((change: DisplayChange) => void) | undefined,
): [DisplaySettings, ChooseDisplay] {
  const [current, setCurrent] = useState<DisplaySettings>(initial);
  const choose: ChooseDisplay = (event, change) => {
    if (onDisplayChange === undefined) return; // The browser submits the form.
    event.preventDefault();
    setCurrent((before) => ({ ...before, ...change }));
    onDisplayChange(change);
  };
  return [current, choose];
}
