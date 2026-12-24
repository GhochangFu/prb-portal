'use client';
// The notice of a page after an action (R1-105, R1-116): it takes the focus. The text comes only from
// a closed list of texts, never from the query.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';

export function FocusNotice({
  tone,
  text,
}: {
  tone: 'success' | 'warning';
  text: string;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus();
  }, [text]);
  return (
    <div role="status" tabIndex={-1} ref={box}>
      <Notice tone={tone}>{text}</Notice>
    </div>
  );
}
