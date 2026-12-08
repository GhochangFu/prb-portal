// The shell context of the current request, read in a server component (layout, not-found).
import { cookies, headers } from 'next/headers';
import { readShellContext, type ShellContext } from './shell-context';

export async function requestShellContext(): Promise<ShellContext> {
  const headerList = await headers();
  const cookieStore = await cookies();
  return readShellContext(
    (name) => headerList.get(name),
    (name) => cookieStore.get(name)?.value,
  );
}
