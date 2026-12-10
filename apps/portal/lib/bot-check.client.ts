'use client';
// The bot check of the account screens (R1-06 428 bot_check_required, planner decision P5): get
// a challenge, solve it in the browser and send the same request 1 more time with the solution.
import { type BotAction, type BotCheckSolution, requestChallenge } from './account-api.client';
import type { ApiResult } from './account-api.types';
import { solvePow } from './pow';

const FAILED = { ok: false, kind: 'bot_check_failed' } as const;

// A function, so that the type of signal.aborted is read again after each await.
function aborted(signal: AbortSignal | undefined): boolean {
  return signal?.aborted === true;
}

function needsBotCheck(result: ApiResult<unknown>): boolean {
  return !result.ok && result.kind === 'code' && result.code === 'bot_check_required';
}

/**
 * Calls call(). On 428 bot_check_required: onSolving(true), requestChallenge(action), solvePow,
 * call(solution), onSolving(false). A second 428, a failed challenge request or no nonce gives
 * { ok: false, kind: 'bot_check_failed' }. Never a third call. An aborted signal (the page went
 * away) stops the solver and sends no second call.
 */
export async function withBotCheck<T>(
  action: BotAction,
  call: (botCheck?: BotCheckSolution) => Promise<ApiResult<T>>,
  onSolving?: (solving: boolean) => void,
  signal?: AbortSignal,
): Promise<ApiResult<T>> {
  const first = await call();
  if (!needsBotCheck(first)) return first;
  onSolving?.(true);
  try {
    const issued = await requestChallenge(action);
    if (!issued.ok || aborted(signal)) return FAILED;
    const { challenge } = issued.value;
    const nonce = await solvePow(challenge, signal === undefined ? undefined : { signal });
    if (nonce === null || aborted(signal)) return FAILED;
    const second = await call({ challenge, nonce });
    return needsBotCheck(second) ? FAILED : second;
  } finally {
    onSolving?.(false);
  }
}
