'use client';
// The state of the 2 pages of the staff password reset (R1-45, planner decision P9): the e-mail
// address of /sign-in/forgot and the verification token of /sign-in/forgot/code. The state is
// only in the memory of this provider (the layout of /sign-in/forgot): never in a URL, a cookie
// or the browser storage. A reload or a new tab starts again at /sign-in/forgot.
import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';

export interface ResetFlow {
  email: string | undefined;
  setEmail(email: string): void;
  token: string | undefined;
  setToken(token: string | undefined): void;
}

const ResetFlowContext = createContext<ResetFlow | undefined>(undefined);

export function ResetFlowProvider({ children }: { children: ReactNode }): ReactElement {
  const [email, setEmailState] = useState<string | undefined>(undefined);
  const [token, setToken] = useState<string | undefined>(undefined);
  const value = useMemo<ResetFlow>(
    () => ({
      email,
      // A new e-mail (a new code) makes the token of an earlier code not valid.
      setEmail(next) {
        setEmailState(next);
        setToken(undefined);
      },
      token,
      setToken,
    }),
    [email, token],
  );
  return <ResetFlowContext.Provider value={value}>{children}</ResetFlowContext.Provider>;
}

export function useResetFlow(): ResetFlow {
  const flow = useContext(ResetFlowContext);
  if (flow === undefined) throw new Error('useResetFlow needs ResetFlowProvider');
  return flow;
}
