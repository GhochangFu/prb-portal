// The second page of the staff password reset (R1-45, proxy.ts: no cookie necessary): the code of
// the e-mail and the new password. With no e-mail in the memory of the flow, the form goes back
// to /sign-in/forgot.
import type { Metadata } from 'next';
import { ResetCodeForm } from '../../../../components/sign-in/ResetCodeForm';

export const metadata: Metadata = {
  title: 'Enter the code and a new password – WBPRB Admin Console',
};

export default function ResetCodePage() {
  return <ResetCodeForm />;
}
