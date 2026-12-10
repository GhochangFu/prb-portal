// Steps 4 and 5 of the match rule (the item plan of R1-08, "The match rule"): the level of 2
// names, and the result for 2 accounts. The date of birth must be equal. The name, the father's
// name and the mother's name (owner answer Q1 of 2026-12-10) each get a level 0, 80, 90 or 100,
// and each must be 80 or more. No edit distance.
import { cleanText, tokensOf, type TextKind } from './clean.js';
import { joinedKey, nameTokens, type NameToken } from './key.js';

export interface IdentityInput {
  name: string;
  dateOfBirth: string; // YYYY-MM-DD
  fatherName: string | null;
  motherName: string | null;
}

export interface MatchFields {
  name: boolean;
  dateOfBirth: boolean;
  fatherName: boolean;
  motherName: boolean;
}

export type MatchLevel = 0 | 80 | 90 | 100;

export type MatchResult =
  { match: boolean; score: number; fields: MatchFields } | { match: false; notCompared: true };

export const FIELD_THRESHOLD = 80;
export const MAX_SCORE = 100;

// 2 tokens are partners: equal keys, or an initial and a token whose key starts with the key of
// the initial (2 initials: equal keys).
function partners(x: NameToken, y: NameToken): boolean {
  if (x.initial === y.initial) return x.key === y.key;
  return x.initial ? y.key.startsWith(x.key) : x.key.startsWith(y.key);
}

// Each token of the shorter list takes 1 different token of the longer list: first the tokens
// that are not initials (equal keys), then the initials. At least 1 token that is not an initial
// takes a partner with an equal key: initials alone do not identify a person. The longer list has
// no more token, or exactly 1 more token when the shorter list has 2 tokens or more.
function coveredBy(short: readonly NameToken[], long: readonly NameToken[]): boolean {
  const extra = long.length - short.length;
  if (extra < 0 || extra > 1 || (extra === 1 && short.length < 2)) return false;
  const used = long.map(() => false);
  const take = (token: NameToken, fits: (other: NameToken) => boolean): boolean => {
    const index = long.findIndex((other, i) => !used[i] && fits(other));
    if (index < 0) return false;
    used[index] = true;
    return true;
  };
  const later: NameToken[] = [];
  for (const token of short) {
    if (token.initial || !take(token, (other) => !other.initial && other.key === token.key)) {
      later.push(token);
    }
  }
  if (later.length === short.length) return false;
  return later.every((token) => take(token, (other) => partners(token, other)));
}

const onlyInitials = (tokens: readonly NameToken[]): boolean =>
  tokens.every((token) => token.initial);

// Step 4: the level of 2 names (or of the names of 2 fathers or 2 mothers). A side of only initials
// gets no level below 100: A and ARUN are not 1 name.
export function nameLevel(a: string, b: string, kind: TextKind): MatchLevel {
  const textA = tokensOf(a, kind).join(' ');
  if (textA !== '' && textA === tokensOf(b, kind).join(' ')) return 100;
  const tokensA = nameTokens(a, kind);
  const tokensB = nameTokens(b, kind);
  if (onlyInitials(tokensA) || onlyInitials(tokensB)) return 0;
  if (joinedKey(tokensA) === joinedKey(tokensB)) return 90;
  if (coveredBy(tokensA, tokensB) || coveredBy(tokensB, tokensA)) return 80;
  return 0;
}

function hasText(parentName: string | null): parentName is string {
  return parentName !== null && cleanText(parentName) !== '';
}

// Step 5: the result for 2 accounts. A side with no father's name or no mother's name is not
// compared (owner answer Q1: both are always required).
export function matchIdentity(a: IdentityInput, b: IdentityInput): MatchResult {
  if (
    !hasText(a.fatherName) ||
    !hasText(b.fatherName) ||
    !hasText(a.motherName) ||
    !hasText(b.motherName)
  ) {
    return { match: false, notCompared: true };
  }
  const dateOfBirth = a.dateOfBirth === b.dateOfBirth;
  const name = nameLevel(a.name, b.name, 'name');
  const father = nameLevel(a.fatherName, b.fatherName, 'father');
  const mother = nameLevel(a.motherName, b.motherName, 'mother');
  const fields: MatchFields = {
    name: name >= FIELD_THRESHOLD,
    dateOfBirth,
    fatherName: father >= FIELD_THRESHOLD,
    motherName: mother >= FIELD_THRESHOLD,
  };
  return {
    match: dateOfBirth && fields.name && fields.fatherName && fields.motherName,
    score: dateOfBirth ? Math.round((name + father + mother) / 3) : 0,
    fields,
  };
}
