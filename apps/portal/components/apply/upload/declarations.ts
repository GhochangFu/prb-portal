// The 2 upload declarations of the draft in the portal (R1-60, revamp §8.1, §8.7): a stored tick
// counts only at the current text version of its declaration (TC-R1-60-55), and the state of the
// upload step needs the files and the 2 declarations (planner decision P19). Pure; no 'use client':
// a server component (the stepper) and a client component (the step) import it.
import {
  DECLARATION_IDS,
  DECLARATION_TEXTS,
  type DeclarationId,
  type DeclarationTexts,
  type DraftView,
  type SectionState,
} from '@prb/application/form';

/** true: the view has the declaration at the current text version. */
export function tickedOf(
  view: DraftView,
  id: DeclarationId,
  texts: DeclarationTexts = DECLARATION_TEXTS,
): boolean {
  const stored = view.declarations[id];
  return stored !== undefined && stored.textVersion === texts[id].textVersion;
}

/**
 * `complete`: each file of the view is checked and the 2 declarations are ticked at the current
 * text version. `not_started`: no checked file and no ticked declaration. Else `incomplete`.
 */
export function uploadStepState(
  view: DraftView,
  texts: DeclarationTexts = DECLARATION_TEXTS,
): SectionState {
  const checked = view.files.filter((file) => file.state === 'checked').length;
  const ticked = DECLARATION_IDS.filter((id) => tickedOf(view, id, texts)).length;
  if (checked === view.files.length && ticked === DECLARATION_IDS.length) return 'complete';
  return checked === 0 && ticked === 0 ? 'not_started' : 'incomplete';
}
