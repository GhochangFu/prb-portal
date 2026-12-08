import { FORMAT_NAMES } from './limits.js';

/** The text formats. Each pattern is a literal and has a linear run time. */

export type FormatName = 'name_en' | 'name_bn' | 'mobile_in' | 'pin_in' | 'email';

/** True when the text is the name of a format of the library. */
export function isFormatName(name: string): name is FormatName {
  return FORMAT_NAMES.includes(name);
}

const NAME_EN = /^[A-Za-z]+(?: [A-Za-z]+)*$/;
const NAME_BN = /^[ঀ-৿]+(?:[\u200C\u200D][ঀ-৿]+)*(?: [ঀ-৿]+(?:[\u200C\u200D][ঀ-৿]+)*)*$/;
const MOBILE_IN = /^[6-9][0-9]{9}$/;
const PIN_IN = /^[1-9][0-9]{5}$/;
const EMAIL = /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/;

const EMAIL_MAX = 254;

/** The number of code points of a text. */
export function countCodePoints(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const next = text.charCodeAt(index + 1);
    if (code >= 0xd800 && code <= 0xdbff && next >= 0xdc00 && next <= 0xdfff) {
      index += 1;
    }
    count += 1;
  }
  return count;
}

/** True when the text has a character U+0000 to U+001F or U+007F. */
export function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/** True when the NFC text has the named format. */
export function matchesFormat(name: FormatName, nfcText: string): boolean {
  switch (name) {
    case 'name_en':
      return NAME_EN.test(nfcText);
    case 'name_bn':
      return NAME_BN.test(nfcText);
    case 'mobile_in':
      return MOBILE_IN.test(nfcText);
    case 'pin_in':
      return PIN_IN.test(nfcText);
    case 'email':
      return countCodePoints(nfcText) <= EMAIL_MAX && EMAIL.test(nfcText);
  }
}
