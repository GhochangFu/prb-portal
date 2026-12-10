// The sign-in page (a page with no session, proxy.ts). Task 9 of R1-24 adds the form; until then
// the page has only its heading, so that the signed-out shell has a page.
import { PageHeader } from '@prb/ui';

export default function SignInPage() {
  return <PageHeader title="Sign in" />;
}
