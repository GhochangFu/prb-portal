// The note of a pair that the check opened again after a decision (R1-152): the staff member sees
// that there was a decision, and why the pair is open.
import { Notice } from '@prb/ui';
import type { ReactElement } from 'react';
import type { DuplicatePairAnswer } from '../../lib/duplicate-view';
import { DUPLICATE_TEXT } from '../../lib/messages';

export function ReopenedNote({ pair }: { pair: DuplicatePairAnswer }): ReactElement | null {
  if (pair.status !== 'open' || !pair.reopened) return null;
  return <Notice tone="warning">{DUPLICATE_TEXT.reopened}</Notice>;
}
