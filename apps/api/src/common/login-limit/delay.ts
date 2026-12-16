// The delay of the pair counter of the login limit (R1-46, brief D1). The take that brings the pair
// count to n (n >= maxFailures) sets a delay of baseSeconds * 2^(n - maxFailures) seconds, and the
// delay stops at capSeconds. With the defaults: 60, 120, 240, 480, then 900 s. The function and the
// Lua text use the same rule, so that the store and the tests agree.

export interface PairDelayRule {
  maxFailures: number; // *LOGIN_MAX_FAILURES
  baseSeconds: number; // *LOGIN_DELAY_BASE_SECONDS
  capSeconds: number; // *LOGIN_LOCK_SECONDS
}

// Above this step the delay is always the cap (the base is 1 s or more, and the cap is a setting
// of at most some hours). Thus no large power is calculated, and the result stays an integer.
const MAX_STEP = 30;

// The delay in seconds for a pair count. 0 when the count is below maxFailures.
export function pairDelaySeconds(count: number, rule: PairDelayRule): number {
  if (count < rule.maxFailures) return 0;
  const step = count - rule.maxFailures;
  if (step > MAX_STEP) return rule.capSeconds;
  return Math.min(rule.baseSeconds * 2 ** step, rule.capSeconds);
}

// The same rule as a local Lua function. The take script starts with this text.
export const PAIR_DELAY_LUA = `
local function pairDelay(count, maxFailures, baseSeconds, capSeconds)
  if count < maxFailures then return 0 end
  local step = count - maxFailures
  if step > ${String(MAX_STEP)} then return capSeconds end
  return math.min(baseSeconds * 2 ^ step, capSeconds)
end
`;
