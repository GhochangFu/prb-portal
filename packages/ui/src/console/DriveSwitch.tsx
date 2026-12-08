'use client';
// The drive switch of the console header: a native select with a visible label (ux §6). Each
// permission of a staff member applies to one drive (design §10); the host gives the drives of
// the staff member and gets the chosen drive id in `onChange`.
import { type ReactElement, useId } from 'react';
import { CONSOLE_TEXT } from './text.js';

export interface ConsoleDrive {
  id: string;
  name: string;
}

export interface DriveSwitchProps {
  drives: readonly ConsoleDrive[];
  /** The id of the current drive. Not given: the first drive. */
  current?: string | undefined;
  onChange?: ((driveId: string) => void) | undefined;
}

export function DriveSwitch({ drives, current, onChange }: DriveSwitchProps): ReactElement {
  const id = useId();
  return (
    <div className="rb-console-drive">
      <label className="rb-label rb-small" htmlFor={id}>
        {CONSOLE_TEXT.drive}
      </label>
      <select
        className="rb-select rb-console-select"
        id={id}
        defaultValue={current}
        onChange={(event) => {
          onChange?.(event.target.value);
        }}
      >
        {drives.map((drive) => (
          <option key={drive.id} value={drive.id}>
            {drive.name}
          </option>
        ))}
      </select>
    </div>
  );
}
