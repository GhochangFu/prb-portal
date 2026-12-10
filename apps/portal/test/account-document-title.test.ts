// @vitest-environment jsdom
// The title of the account pages (components/account/useDocumentTitle.ts). After a
// router.refresh() the streamed metadata of the server can replace or remove the <title>: the hook
// sets its title again.
import { act, cleanup, render } from '@testing-library/react';
import { createElement, type ReactElement } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { useDocumentTitle } from '../components/account/useDocumentTitle.js';

function Page(props: { parts: string[]; error: boolean }): ReactElement | null {
  useDocumentTitle(props.parts, props.error);
  return null;
}

// The callbacks of a MutationObserver run in a microtask.
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

afterEach(() => {
  cleanup();
  document.head.innerHTML = '';
  document.title = '';
});

describe('useDocumentTitle', () => {
  it('TC-R1-44-81 (title) the page sets the step title and the error title', () => {
    const view = render(createElement(Page, { parts: ['Change mobile number'], error: false }));
    expect(document.title).toBe('Change mobile number – WBPRB');
    view.rerender(createElement(Page, { parts: ['Change mobile number'], error: true }));
    expect(document.title).toBe('Error: Change mobile number – WBPRB');
  });

  it('TC-R1-44-81 (title) the title comes back after the document title changes', async () => {
    render(createElement(Page, { parts: ['Change mobile number'], error: false }));
    expect(document.title).toBe('Change mobile number – WBPRB');

    document.title = 'WBPRB';
    await settle();
    expect(document.title).toBe('Change mobile number – WBPRB');
  });

  it('TC-R1-44-81 (title) the title comes back after the title element is removed or replaced', async () => {
    render(createElement(Page, { parts: ['Change email ID'], error: true }));
    expect(document.title).toBe('Error: Change email ID – WBPRB');

    document.head.querySelector('title')?.remove();
    await settle();
    expect(document.title).toBe('Error: Change email ID – WBPRB');

    for (const old of document.head.querySelectorAll('title')) old.remove();
    const streamed = document.createElement('title');
    streamed.textContent = 'Change email ID – WBPRB';
    document.head.append(streamed);
    await settle();
    expect(document.title).toBe('Error: Change email ID – WBPRB');
    expect(document.head.querySelectorAll('title')).toHaveLength(1);
  });

  it('TC-R1-44-81 (title) after the unmount the hook no longer sets the title', async () => {
    const view = render(createElement(Page, { parts: ['Log in'], error: false }));
    view.unmount();
    document.title = 'Profile – WBPRB';
    await settle();
    expect(document.title).toBe('Profile – WBPRB');
  });
});
