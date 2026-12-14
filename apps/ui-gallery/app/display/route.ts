// POST /display for the fixtures (R1-58 plan P13). The gallery has no cookie: the answer is 303 to
// returnTo with `size` and `theme` in the query, which the fixtures read. A value outside the
// closed lists is ignored; resolveDisplayPost keeps the answer on this site. Only POST: other
// methods give 405.
import { resolveDisplayPost, TEXT_SIZES, THEMES } from '@prb/ui';

/** The text of a form field, or null. */
function field(form: FormData | null, name: string): string | null {
  const value = form?.get(name);
  return typeof value === 'string' ? value : null;
}

export async function POST(request: Request): Promise<Response> {
  const form = await request.formData().catch(() => null);
  const { location } = resolveDisplayPost({ returnTo: field(form, 'returnTo') }, { secure: false });
  const url = new URL(location, 'http://gallery.invalid');
  const size = field(form, 'size');
  if (size !== null && TEXT_SIZES.some((value) => String(value) === size)) {
    url.searchParams.set('size', size);
  }
  const theme = field(form, 'theme');
  if (theme !== null && THEMES.some((value) => value === theme)) {
    url.searchParams.set('theme', theme);
  }
  const headers = new Headers({ Location: `${url.pathname}${url.search}` });
  return new Response(null, { status: 303, headers });
}
