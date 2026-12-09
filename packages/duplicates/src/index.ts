// The duplicate check (R1-08): the match rule of the names, the store of the duplicate entries and
// the links, and the check step of the worker.
export { cleanText } from './match/clean.js';
export { FIELD_THRESHOLD, MAX_SCORE, matchIdentity, nameLevel } from './match/match.js';
export type { IdentityInput, MatchFields, MatchLevel, MatchResult } from './match/match.js';
