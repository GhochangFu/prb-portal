// The check of the actor and of the reason of a version record (R1-108): the command `record` and
// the recorder of the drafts have the same rule.
const ACTOR = /^[A-Za-z0-9._-]{1,64}$/;
const CONTROL = /\p{Cc}/u;
const REASON_MAX = 1000;

/**
 * The checked options of `record`, or `null` for a usage error. The reason is trimmed: 1 to 1,000
 * code points and no control character.
 */
export function recordOptions(
  actor: string | undefined,
  reason: string | undefined,
): { actor: string; reason: string } | null {
  if (actor === undefined || reason === undefined || !ACTOR.test(actor)) {
    return null;
  }
  const trimmed = reason.trim();
  const length = Array.from(trimmed).length;
  if (length < 1 || length > REASON_MAX || CONTROL.test(trimmed)) {
    return null;
  }
  return { actor, reason: trimmed };
}
