// POST /display: sets the 2 display cookies (theme and text size) and sends the browser back to
// the page (proposal P6, decision D4). Public by design: it reads no data and changes only the
// display cookies of the caller, from closed lists. `returnTo` must be a path of this site.
// The module exports POST only, so other methods get 405.
import { resolveDisplayPost } from '@prb/ui';

function field(form: FormData, name: string): string | null {
  const value = form.get(name);
  return typeof value === 'string' ? value : null;
}

async function readForm(request: Request): Promise<FormData | null> {
  try {
    return await request.formData();
  } catch {
    return null; // Not a form body: no cookie, back to the home page.
  }
}

export async function POST(request: Request): Promise<Response> {
  const form = await readForm(request);
  const { location, setCookies } = resolveDisplayPost(
    form === null
      ? {}
      : {
          theme: field(form, 'theme'),
          size: field(form, 'size'),
          returnTo: field(form, 'returnTo'),
        },
    { secure: process.env.NODE_ENV === 'production' },
  );
  const headers = new Headers({ Location: location });
  for (const line of setCookies) headers.append('Set-Cookie', line);
  return new Response(null, { status: 303, headers });
}
