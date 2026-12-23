'use client';
// An error of a contact change form that is not about 1 field (R1-105): it takes the focus. The
// text comes from CONTACT_TEXT, never from the answer of the admin group.
import { Notice } from '@prb/ui';
import { useEffect, useRef, type ReactElement } from 'react';
import { CONTACT_TEXT } from '../../lib/messages';

export interface Problem {
  message: string;
  requestId?: string | undefined;
}

export function ProblemNotice({ problem }: { problem: Problem }): ReactElement {
  const box = useRef<HTMLDivElement>(null);
  // Each new problem is a new object: the focus goes back to it.
  useEffect(() => {
    box.current?.focus();
  }, [problem]);
  return (
    <div role="alert" tabIndex={-1} ref={box}>
      <Notice tone="danger">
        <p>{problem.message}</p>
        {problem.requestId === undefined ? null : (
          <p>{CONTACT_TEXT.requestId(problem.requestId)}</p>
        )}
      </Notice>
    </div>
  );
}
