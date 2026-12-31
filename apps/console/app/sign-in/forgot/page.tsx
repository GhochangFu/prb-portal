// The first page of the staff password reset (R1-45, proxy.ts: no cookie necessary): the e-mail
// address. The answer is the same for each address (no account enumeration).
import { PageStrip } from '@prb/ui';
import type { Metadata } from 'next';
import { ForgotForm } from '../../../components/sign-in/ForgotForm';
import { TEXT } from '../../../lib/messages';

export const metadata: Metadata = { title: 'Reset your password – WBPRB Admin Console' };

export default function ForgotPage() {
  return (
    <>
      <PageStrip icon="lock" title={TEXT.resetTitle} lead={TEXT.resetLead} />
      <ForgotForm />
    </>
  );
}
