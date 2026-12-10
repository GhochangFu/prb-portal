'use client';
// The <title> of the application page (R1-14): it starts with the section or the step, then the
// drive (Accessibility.md "a page <title> that starts with the step").
import type { ReactElement } from 'react';
import { useDocumentTitle } from '../account/useDocumentTitle';

export function DocumentTitle({
  parts,
  error = false,
}: {
  parts: readonly string[];
  error?: boolean;
}): ReactElement | null {
  useDocumentTitle(parts, error);
  return null;
}
