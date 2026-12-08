// The bot check of the OTP request, of the registration and of the login (design 16.1, owner
// decision 2026-12-08, owner answer Q16): an own proof-of-work challenge behind an adapter, no
// third party.
export { loadBotCheckConfig } from './config.js';
export type { BotCheckConfig } from './config.js';
export { BOT_CHECK_ACTIONS } from './challenge.js';
export type { BotCheckAction, BotCheckAdapter, IssuedChallenge } from './challenge.js';
export { createPowAdapter } from './pow.js';
export { createFakeAdapter } from './fake.js';
export { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE_SECONDS, createBotCheckGate } from './gate.js';
export type { BotCheckGate, BotCheckResult } from './gate.js';
export { enforceBotCheck } from './enforce.js';
export type { BotCheckEffects, BotCheckRequest } from './enforce.js';
export { solveChallenge } from './solve.js';
