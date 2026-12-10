'use client';
// The request ID of proxy.ts for the client components of a page: the error page shows it. The
// root layout gives it; the server render of the error page reads it too (no script needed).
import { createContext, useContext, type ReactElement, type ReactNode } from 'react';

const RequestIdContext = createContext<string | undefined>(undefined);

export function RequestIdProvider({
  value,
  children,
}: {
  value: string | undefined;
  children: ReactNode;
}): ReactElement {
  return <RequestIdContext value={value}>{children}</RequestIdContext>;
}

export function useRequestId(): string | undefined {
  return useContext(RequestIdContext);
}
