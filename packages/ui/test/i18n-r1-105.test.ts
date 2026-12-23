// R1-105 Task 16: the texts of the contact change request in the portal. Each text is in the 2
// languages. The messages of R1-105 are English only and name 2 labels of the portal, so the
// Bengali form of these 2 labels has the English label in brackets (owner decision). The console
// is English only.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoDir } from './support/css.js';
import { R1_105_KEYS } from './support/i18n-later.js';

type Messages = Record<string, string>;

const read = (path: string): string => readFileSync(join(repoDir, path), 'utf8');
const messagesOf = (lang: 'en' | 'bn'): Messages =>
  JSON.parse(read(`packages/ui/i18n/${lang}.json`)) as Messages;

const en = messagesOf('en');
const bn = messagesOf('bn');
const BENGALI = /[\u0980-\u09FF]/;
const PLACEHOLDER = /\{\w+\}/g;

/** The 2 labels that the English messages name. */
const NAMED: Messages = {
  'contactRequest.link': 'আমার যোগাযোগ পরিবর্তনের অনুরোধ আছে (I have a contact change request)',
  'contactRequest.refuse': 'এটি আমি করিনি (This was not me)',
};

function keysOf(messages: Messages): string[] {
  return Object.keys(messages).filter((key) => key.startsWith('contactRequest.'));
}

describe('the texts of the contact change request', () => {
  it('TC-R1-105-07 each key is in en.json and bn.json, in the same order', () => {
    expect(R1_105_KEYS.length).toBeGreaterThan(0);
    expect(keysOf(en)).toEqual(R1_105_KEYS);
    expect(keysOf(bn)).toEqual(R1_105_KEYS);
  });

  it('TC-R1-105-07 no text is empty, each Bengali text is Bengali and has the same placeholders', () => {
    expect(keysOf(en).length).toBeGreaterThan(0);
    for (const key of R1_105_KEYS) {
      const english = en[key] ?? '';
      const bengali = bn[key] ?? '';
      expect(english.trim(), key).not.toBe('');
      expect(english, key).not.toMatch(BENGALI);
      expect(bengali, key).toMatch(BENGALI);
      expect(bengali, key).not.toBe(english);
      expect((bengali.match(PLACEHOLDER) ?? []).sort(), key).toEqual(
        (english.match(PLACEHOLDER) ?? []).sort(),
      );
    }
  });

  it('TC-R1-105-83 only the 2 labels that the messages name have English words in Bengali', () => {
    expect(keysOf(bn).length).toBeGreaterThan(0);
    for (const key of R1_105_KEYS) {
      const named = NAMED[key];
      if (named !== undefined) expect(bn[key], key).toBe(named);
      // The placeholders and the example of a registration number are no English text.
      else {
        const text = (bn[key] ?? '').replace(PLACEHOLDER, '').replaceAll('WBPRB26R0412887', '');
        expect(text, key).not.toMatch(/[A-Za-z]/);
      }
    }
  });

  it('TC-R1-105-83 the messages name the English labels of the portal', () => {
    const templates = read('packages/notify/src/templates.ts');
    for (const key of Object.keys(NAMED)) {
      expect(en[key], key).toBeTruthy();
      expect(templates, key).toContain(`"${en[key] ?? ''}"`);
    }
  });

  it('TC-R1-105-07 the texts of the console have no Bengali letter', () => {
    const source = read('apps/console/lib/messages.ts');
    const start = source.indexOf('CONTACT_TEXT');
    expect(start).toBeGreaterThan(-1);
    expect(source.slice(start)).not.toMatch(BENGALI);
  });
});
