// The send of a draft (R1-108, decision R12). The admin group wants a second factor of the last
// 300 s. With a typed code the console first renews the factor, then it sends the draft, so the
// step works with no script. A code that is not good is an error of the code field and makes no
// send. The code goes only into the JSON body of the renew: never into a page, a URL or the log.
import 'server-only';
import { actDraft, type JsonBody, type PostAnswer } from './admin-api.server';
import { renewSecondFactor, type PostForward } from './contact-api.server';
import { DRAFT_TEXT } from './draft-messages';
import { draftOutcome, type DraftOutcome } from './draft-view';
import { normalizeCode } from './forms';
import { TEXT, tooManyTriesMessage } from './messages';

export type SendOutcome =
  | DraftOutcome
  /** The sentence of the code field. */
  | { kind: 'code-error'; text: string };

// An answer of the renew that is not a success. A 400 or a 422 is not a refusal of the draft.
function renewOutcome(answer: PostAnswer): SendOutcome {
  if (!('status' in answer)) return draftOutcome('send', answer);
  const { status, body } = answer;
  const code = (body as { error?: unknown } | null)?.error;
  if (status === 401 && code === 'second_factor_invalid') {
    return { kind: 'code-error', text: TEXT.code };
  }
  if (status === 409 && code === 'enrolment_required') {
    return { kind: 'code-error', text: DRAFT_TEXT.codeEnrolment };
  }
  if (status === 429) {
    return { kind: 'code-error', text: tooManyTriesMessage(answer.retryAfterSeconds) };
  }
  const known = status === 401 || status === 403 || status >= 500;
  return draftOutcome('send', { status: known ? status : 500, body: null });
}

/** The renew (only with a typed code), then the send. */
export async function sendAct(
  id: string,
  body: JsonBody,
  typedCode: string,
  call: { token: string; forward: PostForward },
): Promise<SendOutcome> {
  if (typedCode.trim() !== '') {
    const code = normalizeCode(typedCode.trim());
    if (!code.ok) return { kind: 'code-error', text: code.message };
    const renewed = await renewSecondFactor(call.token, call.forward, code.code);
    const done = 'status' in renewed && renewed.status >= 200 && renewed.status < 300;
    if (!done) return renewOutcome(renewed);
  }
  const outcome = draftOutcome('send', await actDraft({ id, action: 'send' }, body, call));
  return outcome.kind === 'code-needed'
    ? { kind: 'code-error', text: DRAFT_TEXT.codeNeeded }
    : outcome;
}
