'use client';
// The title of an account page changes with the step and with an error (ux §10 2.4.2).
import { pageTitle } from '@prb/ui';
import { useEffect } from 'react';

/** document.title = pageTitle(parts, { error }) of @prb/ui after each change. */
export function useDocumentTitle(parts: readonly string[], error: boolean): void {
  const title = pageTitle(parts, { error });
  useEffect(() => {
    document.title = title;
  }, [title]);
}
