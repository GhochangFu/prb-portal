// @vitest-environment jsdom
// The frame of the account screens (R1-62, revamp §6.5): 1 centred column of 30rem with the head
// and 1 card with the content (AccountFrame), and the error summary of the log-in form inside the
// card. The calls to C are mocks; the bot check solver is a mock.
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  logIn: vi.fn(),
  logOut: vi.fn(),
  requestChallenge: vi.fn(),
}));
vi.mock('../lib/account-api.client', () => api);
vi.mock('../lib/pow', () => ({ solvePow: () => Promise.resolve('n1') }));

const { AccountFrame } = await import('../components/account/AccountFrame.js');
const { LogInForm } = await import('../components/account/LogInForm.js');

beforeEach(() => {
  api.logIn.mockReset();
  api.requestChallenge.mockReset();
  api.requestChallenge.mockResolvedValue({
    ok: true,
    value: { challenge: 'c1', difficultyBits: 8, expiresInSeconds: 120 },
  });
});

afterEach(() => {
  cleanup();
});

function follows(first: Element, second: Element): boolean {
  return (first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
}

describe('the frame of the account screens', () => {
  it('TC-R1-62-13 (unit) AccountFrame puts the head before 1 card', () => {
    const view = render(
      createElement(
        AccountFrame,
        { head: createElement('h1', null, 'T') },
        createElement('form', null, createElement('input', { name: 'a' })),
      ),
    );
    const root = view.container.firstElementChild;
    expect(root?.tagName).toBe('DIV');
    expect(root?.className).toBe('rb-account');
    const children = Array.from(root?.children ?? []);
    expect(children.map((child) => child.tagName)).toEqual(['H1', 'DIV']);
    expect(children[1]?.className).toBe('rb-account-card');
    expect(children[1]?.querySelector('form input[name="a"]')).not.toBeNull();
    expect(view.container.querySelector('.rb-compact')).toBeNull();
    expect(view.container.querySelector('[style]')).toBeNull();
  });

  it('TC-R1-62-16 (unit) the log-in errors show inside the card', async () => {
    const view = render(createElement(LogInForm, { lang: 'en', target: '/profile', helpline: '' }));
    const button = view.container.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (button === null) throw new Error('no submit button');
    await waitFor(() => {
      expect(button.disabled).toBe(false);
    });
    const form = view.container.querySelector('form');
    if (form === null) throw new Error('no form');
    await act(async () => {
      fireEvent.submit(form);
      await Promise.resolve();
    });
    const summary = view.container.querySelector('.rb-errsum');
    const card = view.container.querySelector('.rb-account-card');
    const login = view.container.querySelector('#login');
    expect(summary).not.toBeNull();
    expect(card).not.toBeNull();
    expect(login).not.toBeNull();
    expect(card?.contains(summary)).toBe(true);
    expect(follows(summary as Element, login as Element)).toBe(true);
    expect(api.logIn).toHaveBeenCalledTimes(0);
    const h1 = view.container.querySelector('h1');
    expect(h1?.closest('.rb-account')).not.toBeNull();
    expect(h1?.closest('.rb-account-card')).toBeNull();
  });
});
