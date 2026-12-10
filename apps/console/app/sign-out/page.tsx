// The sign-out page (a session page, proxy.ts). A GET only shows the button: the button sends
// DELETE /admin/v1/session from the browser, so the admin group checks the Origin.
import { PageHeader } from '@prb/ui';
import type { Metadata } from 'next';
import { SignOutButton } from '../../components/sign-in/SignOutButton';

export const metadata: Metadata = { title: 'Sign out – WBPRB Admin Console' };

export default function SignOutPage() {
  return (
    <>
      <PageHeader title="Sign out" lead="Sign out of the console on this device." />
      <SignOutButton />
    </>
  );
}
