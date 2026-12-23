// @vitest-environment jsdom
// The live password rule at sign-up (R1-97, package D): the check of the length is the check of the
// server, and a screen reader hears each new state 1 time.
import { PASSWORD_MIN, normalizePassword } from '@prb/accounts/password';
import { Icon, type Lang } from '@prb/ui';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PasswordRule } from '../components/account/PasswordRule.js';
import { passwordLengthMet } from '../lib/account-rules.js';

const RULE_ID = 'password-rule';
const MET_MESSAGE = 'The password has 10 characters or more.';
const NOT_MET_MESSAGE = 'At least 10 characters: Not met yet';

function rule(lang: Lang) {
  return createElement(PasswordRule, { lang, inputId: 'password', ruleId: RULE_ID });
}

function show(lang: Lang = 'en'): { box: HTMLInputElement; line: HTMLElement; live: HTMLElement } {
  const { container } = render(
    createElement(Fragment, null, createElement('input', { id: 'password' }), rule(lang)),
  );
  const box = container.querySelector('input');
  const line = document.getElementById(RULE_ID);
  const live = container.querySelector<HTMLElement>('[role="status"]');
  if (box === null || line === null || live === null) throw new Error('a part is not in the page');
  return { box, line, live };
}

/** 1 key: the box gets the value and the input event, and `ms` pass. */
function type(box: HTMLInputElement, value: string, ms = 0): void {
  fireEvent.input(box, { target: { value } });
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** Each text that the live region gets, in order. */
function textsOf(live: HTMLElement): () => string[] {
  const texts: string[] = [];
  const observer = new MutationObserver((records) => {
    if (records.length > 0) texts.push(live.textContent);
  });
  observer.observe(live, { childList: true, characterData: true, subtree: true });
  return () => {
    if (observer.takeRecords().length > 0) texts.push(live.textContent);
    return texts;
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('the live password rule', () => {
  it('TC-R1-97-79 the rule equals the server rule', () => {
    const serverMet = (value: string): boolean => {
      try {
        normalizePassword(value);
        return true;
      } catch (error) {
        return (error as { code?: unknown }).code !== 'password_too_short';
      }
    };
    const values: [string, boolean][] = [
      ['', false],
      // The values of TC-R1-44-10.
      ['Abcdefgh1', false],
      ['Abcdefgh12', true],
      ['a'.repeat(128), true],
      ['a'.repeat(129), true],
      ['নীল-আকাশ-২০২৭-ঘর', true],
      ['Abcdefgh\u09DF', true], // 9 code points as typed, 10 in NFC
      ['Abcdefghie\u0301', true], // 11 code points as typed, 10 in NFC
      ['Abcdefghe\u0301', false], // 10 code points as typed, 9 in NFC
      ['riya-das-pass', true],
      ['pw9876500011x', true],
      ['x20040520y', true],
      ['x20052004y', true],
      ['x200504y', false],
      ['x200504y-abc', true],
      ['😀'.repeat(9), false], // its length is 18
      ['😀'.repeat(10), true],
      [' '.repeat(10), true],
      ['a'.repeat(4097), true],
    ];
    for (const [index, [value, met]] of values.entries()) {
      expect(serverMet(value), `server ${String(index)}`).toBe(met);
      expect(passwordLengthMet(value), `browser ${String(index)}`).toBe(met);
    }
  });

  it('TC-R1-97-79 the number of the text is PASSWORD_MIN, in the digits of the language', () => {
    expect(PASSWORD_MIN).toBe(10);
    expect(show('en').line.textContent).toBe('At least 10 characters Not met yet');
    cleanup();
    const { box, line } = show('bn');
    expect(line.textContent).toBe('অন্তত ১০টি অক্ষর এখনও পূরণ হয়নি');
    type(box, 'Abcdefgh12');
    expect(line.textContent).toBe('অন্তত ১০টি অক্ষর পূরণ হয়েছে');
  });

  it('TC-R1-97-78 (unit) the line changes with the key: the word, the icon and the class', () => {
    const { box, line } = show();
    const icon = (name: 'info' | 'check'): string =>
      renderToStaticMarkup(createElement(Icon, { name }));
    const expectState = (met: boolean): void => {
      expect(line.className).toBe(met ? 'rb-pwrule rb-pwrule-met' : 'rb-pwrule');
      expect(line.querySelector('.rb-pwrule-state')?.textContent).toBe(met ? 'Met' : 'Not met yet');
      expect(line.querySelector('svg')?.outerHTML).toBe(icon(met ? 'check' : 'info'));
    };
    expectState(false);
    type(box, 'Abcdefgh1');
    expectState(false);
    type(box, 'Abcdefgh12');
    expectState(true);
    type(box, 'Abcdefgh1');
    expectState(false);
  });

  it('TC-R1-97-80 1 message for each new state', () => {
    const { box, live } = show();
    expect(live.textContent).toBe('');
    const texts = textsOf(live);
    const letters = 'Kantha-Stitch-2';
    expect(letters).toHaveLength(15);
    for (let n = 1; n <= 9; n += 1) type(box, letters.slice(0, n), 600);
    expect(texts()).toEqual([]);
    type(box, letters.slice(0, 10), 499);
    expect(texts()).toEqual([]);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(texts()).toEqual([MET_MESSAGE]);
    for (let n = 11; n <= 15; n += 1) type(box, letters.slice(0, n), 600);
    expect(texts()).toEqual([MET_MESSAGE]);
    for (let n = 14; n >= 9; n -= 1) type(box, letters.slice(0, n), 600);
    expect(texts()).toEqual([MET_MESSAGE, NOT_MET_MESSAGE]);
    type(box, letters.slice(0, 10), 600);
    expect(texts()).toEqual([MET_MESSAGE, NOT_MET_MESSAGE, MET_MESSAGE]);
    for (const text of texts()) expect(text).not.toContain(letters.slice(0, 9));
  });

  it('TC-R1-97-80 fast changes around 10 letters give at most 1 message for each new state', () => {
    const { box, live } = show();
    const texts = textsOf(live);
    // 9, 10, 9, 10, 9: the state at the end is the state at the start.
    for (const n of [9, 10, 9, 10, 9]) type(box, 'a'.repeat(n), 100);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(texts()).toEqual([]);
    for (const n of [10, 9, 10]) type(box, 'a'.repeat(n), 100);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(texts()).toEqual([MET_MESSAGE]);
    for (const n of [9, 10, 9, 10, 11]) type(box, 'a'.repeat(n), 100);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(texts()).toEqual([MET_MESSAGE]);
  });

  it('TC-R1-97-80 the timer ends with the page', () => {
    const { box } = show();
    type(box, 'Abcdefgh12');
    expect(vi.getTimerCount()).toBe(1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('TC-R1-97-85 (unit) the server markup has the rule as a text and an empty live region', () => {
    const page = document.createElement('div');
    page.innerHTML = renderToStaticMarkup(rule('en'));
    const [line, live] = Array.from(page.children);
    expect(page.children).toHaveLength(2);
    expect(line?.id).toBe(RULE_ID);
    expect(line?.textContent).toBe('At least 10 characters Not met yet');
    expect(live?.getAttribute('role')).toBe('status');
    expect(live?.className).toBe('rb-sr');
    expect(live?.textContent).toBe('');
  });
});
