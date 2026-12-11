'use client';
// The title of an account page changes with the step and with an error (ux §10 2.4.2). After a
// router.refresh() the streamed metadata of the server can replace or remove the <title>, so the
// hook watches <head> and sets its title again.
import { pageTitle, type Lang } from '@prb/ui';
import { useEffect } from 'react';

/**
 * document.title = pageTitle(parts, { error, lang }) of @prb/ui after each change, kept while
 * mounted. With no lang the error prefix is English (the account pages).
 */
export function useDocumentTitle(parts: readonly string[], error: boolean, lang?: Lang): void {
  const title = pageTitle(parts, lang === undefined ? { error } : { error, lang });
  useEffect(() => {
    const apply = (): void => {
      if (document.title !== title) document.title = title;
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
    };
  }, [title]);
}
