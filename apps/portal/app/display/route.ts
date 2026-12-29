// POST /display: sets the 2 display cookies (theme and text size) from closed lists and sends
// 303 to a path of this site (proposal P6, decision D4), with Bengali off to an English one (R1-151). Public by design: it reads no data and
// changes only the display cookies of the caller. Only POST: other methods give 405.
import { languageHref, resolveDisplayPost } from '@prb/ui';
import { bengaliShown } from '../../lib/portal-env';

/** The text of a form field, or null. */
function field(form: FormData | null, name: string): string | null {
  const value = form?.get(name);
  return typeof value === 'string' ? value : null;
}

export async function POST(request: Request): Promise<Response> {
  // A body that is not a form sets no cookie and goes to the home page.
  const form = await request.formData().catch(() => null);
  const { location, setCookies } = resolveDisplayPost(
    { theme: field(form, 'theme'), size: field(form, 'size'), returnTo: field(form, 'returnTo') },
    { secure: process.env.NODE_ENV === 'production' },
  );
  const headers = new Headers({
    Location: bengaliShown() ? location : languageHref(location, 'en'),
  });
  for (const line of setCookies) headers.append('Set-Cookie', line);
  return new Response(null, { status: 303, headers });
}
