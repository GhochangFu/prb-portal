// The wait of useUpBotCheck (support.ts). The bot check counts in fixed windows of clock time
// (packages/bot-check/src/gate.ts): at the end of a window the count of a device starts again. A
// test that uses up the free requests just before that end then gets 202 in place of 428.

/**
 * The time (ms) from nowMs to the next window, when the present window ends in less than marginMs.
 * If not, 0.
 */
export function windowWaitMs(nowMs: number, windowSeconds: number, marginMs: number): number {
  const windowMs = windowSeconds * 1000;
  if (!(windowMs > marginMs)) throw new Error('the window must be longer than the margin');
  const leftMs = windowMs - (nowMs % windowMs);
  return leftMs < marginMs ? leftMs : 0;
}
