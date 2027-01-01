// The tone of the badge of a state in the lists of the console (R1-161). A state that the console
// does not know is neutral: its word is "Unknown".
import type { StateTone } from '@prb/ui';

const PAIR: Readonly<Record<string, StateTone>> = {
  open: 'warning',
  duplicate: 'info',
};
const CONTACT_REQUEST: Readonly<Record<string, StateTone>> = {
  waiting: 'warning',
  completed: 'success',
  refused: 'danger',
  invalid: 'danger',
};
const MESSAGE: Readonly<Record<string, StateTone>> = {
  sent: 'success',
  failed: 'danger',
};
const DRAFT: Readonly<Record<string, StateTone>> = {
  open: 'info',
  sent: 'warning',
  recorded: 'success',
};
const VERSION: Readonly<Record<string, StateTone>> = {
  recorded: 'info',
  prepared: 'warning',
  approved: 'info',
  refused: 'danger',
  awaiting_recheck: 'warning',
  recheck_refused: 'danger',
  published: 'success',
};
const CHAIN: Readonly<Record<string, StateTone>> = {
  ok: 'success',
  broken: 'danger',
  unavailable: 'danger',
};

const toneIn =
  (tones: Readonly<Record<string, StateTone>>) =>
  (state: string): StateTone =>
    Object.hasOwn(tones, state) ? (tones[state] ?? 'neutral') : 'neutral';

export const pairTone = toneIn(PAIR);
export const contactRequestTone = toneIn(CONTACT_REQUEST);
export const messageTone = toneIn(MESSAGE);
export const draftTone = toneIn(DRAFT);
export const versionTone = toneIn(VERSION);
export const chainTone = toneIn(CHAIN);
