'use client';
// The declaration checkbox of a picture card (R1-60, revamp §8.1, §8.2, lead decision L5). It is
// disabled until the candidate closed the rules window with the tab of the card seen, or while
// the declaration is stored; a disabled box points to a visible hint (TC-R1-60-21). The host keeps
// the state: the box is controlled.
import { t, type Lang } from '@prb/ui';
import type { ReactElement } from 'react';

export interface DeclarationCheckboxProps {
  lang: Lang;
  /** The id of the input (the target of the error summary). */
  id: string;
  label: string;
  /** The id of the hint, shown only when the box is not enabled. */
  hintId: string;
  enabled: boolean;
  checked: boolean;
  onChange: (next: boolean) => void;
}

export function DeclarationCheckbox(props: DeclarationCheckboxProps): ReactElement {
  const { lang, id, label, hintId, enabled, checked, onChange } = props;
  return (
    <>
      <label className="rb-choice">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={!enabled}
          aria-describedby={enabled ? undefined : hintId}
          onChange={(event) => {
            // A browser gives no click to a disabled box; this guard is for each other way.
            if (!enabled) return;
            onChange(event.currentTarget.checked);
          }}
        />
        <span>{label}</span>
      </label>
      {enabled ? null : (
        <p className="rb-hint" id={hintId}>
          {t(lang, 'upload.declaration.hint')}
        </p>
      )}
    </>
  );
}
