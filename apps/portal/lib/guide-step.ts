// The step IDs of a guide "How to apply" that agree with the application form (R1-150). The guide
// script (guide/walk.ts) and the portal use the same function, so a link finds the step. No import:
// the script reads this file with no build.

/** The ID of the guide step for a section of the form: `class_x` gives `form-class-x`. */
export function formStepId(sectionId: string): string {
  const id = sectionId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `form-${id}`;
}

/** The ID of the element of a step on the guide page. */
export function stepAnchor(stepId: string): string {
  return `step-${stepId}`;
}
