// POST /menu-size: keeps the size of the side menu (R1-161) in 1 cookie from a closed list and sends
// 303 to a path of this site. Public by design, as /display: it reads no data and changes only the
// cookie of the caller. Only POST: other methods give 405.
import { resolveMenuSizePost } from '@prb/ui';

/** The text of a form field, or null. */
function field(form: FormData | null, name: string): string | null {
  const value = form?.get(name);
  return typeof value === 'string' ? value : null;
}

export async function POST(request: Request): Promise<Response> {
  // A body that is not a form sets no cookie and goes to the home page.
  const form = await request.formData().catch(() => null);
  const { location, setCookies } = resolveMenuSizePost(
    { size: field(form, 'size'), returnTo: field(form, 'returnTo') },
    { secure: process.env.NODE_ENV === 'production' },
  );
  const headers = new Headers({ Location: location });
  for (const line of setCookies) headers.append('Set-Cookie', line);
  return new Response(null, { status: 303, headers });
}
