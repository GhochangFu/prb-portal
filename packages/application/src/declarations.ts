// The 2 upload declarations of a draft (R1-60, lead decisions L1 and L2): their IDs, the text key
// and the text version of each, the check of the body of a PUT, the read of the stored column and
// the change of a PUT (declarationChangeOf).
// This file is in the entry `./form`: it imports nothing.

export const DECLARATION_IDS = ['photo', 'signature'] as const;
export type DeclarationId = (typeof DECLARATION_IDS)[number];

export interface DeclarationText {
  textKey: string;
  textVersion: number;
}
export type DeclarationTexts = Readonly<Record<DeclarationId, DeclarationText>>;

/** The current text of each declaration. A new text gets a new version (TC-R1-60-55). */
export const DECLARATION_TEXTS: DeclarationTexts = Object.freeze({
  photo: Object.freeze({ textKey: 'upload.declaration.photo', textVersion: 1 }),
  signature: Object.freeze({ textKey: 'upload.declaration.signature', textVersion: 1 }),
});

/** A declaration as the draft stores it. */
export interface StoredDeclaration {
  textKey: string;
  textVersion: number;
  lang: 'en' | 'bn';
  /** ISO. */
  tickedAt: string;
}
export type DraftDeclarations = Partial<Record<DeclarationId, StoredDeclaration>>;

/** The body of the PUT of a declaration. */
export interface DeclarationBody {
  version: number;
  textVersion: number;
  lang: 'en' | 'bn';
  ticked: boolean;
}

const BODY_KEYS = ['lang', 'textVersion', 'ticked', 'version'];
const STORED_KEYS = ['lang', 'textKey', 'textVersion', 'tickedAt'];
const MAX_INT = 2147483647;
/** An ISO time with a zone (`Date.prototype.toISOString` gives this form). */
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

export function isDeclarationId(value: string): value is DeclarationId {
  return (DECLARATION_IDS as readonly string[]).includes(value);
}

/** A plain object with exactly these keys (own keys, any order). */
function hasKeys(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  const own = Object.keys(value).sort();
  return own.length === keys.length && own.every((key, index) => key === keys[index]);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= MAX_INT;
}

function isLang(value: unknown): value is 'en' | 'bn' {
  return value === 'en' || value === 'bn';
}

/**
 * null: not a plain object; a key that is not 1 of the 4; version or textVersion not an integer
 * from 1 to 2147483647; lang not 'en' or 'bn'; ticked not a boolean.
 */
export function parseDeclarationBody(body: unknown): DeclarationBody | null {
  if (!hasKeys(body, BODY_KEYS)) return null;
  const { version, textVersion, lang, ticked } = body;
  if (!isCount(version) || !isCount(textVersion) || !isLang(lang) || typeof ticked !== 'boolean') {
    return null;
  }
  return { version, textVersion, lang, ticked };
}

function storedOf(value: unknown): StoredDeclaration | null {
  if (!hasKeys(value, STORED_KEYS)) return null;
  const { textKey, textVersion, lang, tickedAt } = value;
  if (
    typeof textKey !== 'string' ||
    !isCount(textVersion) ||
    !isLang(lang) ||
    typeof tickedAt !== 'string' ||
    !ISO_TIME.test(tickedAt)
  ) {
    return null;
  }
  return { textKey, textVersion, lang, tickedAt };
}

/** The stored column as DraftDeclarations: only the 2 IDs, only an entry with the 4 keys of the
 * right types. A new copy. */
export function storedDeclarationsOf(value: unknown): DraftDeclarations {
  const out: DraftDeclarations = {};
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return out;
  for (const id of DECLARATION_IDS) {
    if (!Object.hasOwn(value, id)) continue;
    const stored = storedOf((value as Record<string, unknown>)[id]);
    if (stored !== null) out[id] = stored;
  }
  return out;
}

/** The result of a PUT of a declaration (planner decisions P7 and P8). */
export type DeclarationChange =
  | { kind: 'unchanged' }
  | {
      kind: 'changed';
      action: 'application.declaration_ticked' | 'application.declaration_unticked';
      next: DraftDeclarations;
      /** The stored declaration with its ID, or null when nothing is stored. */
      oldValue: Record<string, unknown> | null;
      newValue: Record<string, unknown>;
    };

/**
 * The change of a declaration. Pure. `text` is the current text of the ID; body.textVersion is
 * already equal to it. The same state (a tick of a stored declaration of the same text version,
 * an untick of a declaration that is not stored) is `unchanged`: the stored lang and tickedAt
 * stay. A tick stores the text, the lang and the time `now`; an untick removes the declaration.
 */
export function declarationChangeOf(
  stored: DraftDeclarations,
  id: DeclarationId,
  body: DeclarationBody,
  text: DeclarationText,
  now: Date,
): DeclarationChange {
  const current = stored[id];
  const oldValue = current === undefined ? null : { declaration: id, ...current };
  if (!body.ticked) {
    if (current === undefined) return { kind: 'unchanged' };
    const next: DraftDeclarations = {};
    for (const other of DECLARATION_IDS) {
      const value = stored[other];
      if (other !== id && value !== undefined) next[other] = value;
    }
    return {
      kind: 'changed',
      action: 'application.declaration_unticked',
      next,
      oldValue,
      newValue: { declaration: id },
    };
  }
  if (current?.textVersion === text.textVersion) return { kind: 'unchanged' };
  const declaration: StoredDeclaration = {
    textKey: text.textKey,
    textVersion: text.textVersion,
    lang: body.lang,
    tickedAt: now.toISOString(),
  };
  return {
    kind: 'changed',
    action: 'application.declaration_ticked',
    next: { ...stored, [id]: declaration },
    oldValue,
    newValue: {
      declaration: id,
      textKey: declaration.textKey,
      textVersion: declaration.textVersion,
      lang: declaration.lang,
    },
  };
}
