// The layout of the 2 pages of the staff password reset (R1-45): the provider of the state of the
// flow stays mounted between /sign-in/forgot and /sign-in/forgot/code (planner decision P9).
import type { ReactNode } from 'react';
import { ResetFlowProvider } from '../../../components/sign-in/ResetFlow';

export default function ForgotLayout({ children }: { children: ReactNode }) {
  return <ResetFlowProvider>{children}</ResetFlowProvider>;
}
