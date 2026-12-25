// GET /bn/drives/<code>/official-pdf (R1-131): the official PDF of the advertisement. HEAD gives
// 405, as the other methods: Next.js would answer it with GET, which makes a signed link.
import { officialPdfResponse } from '../../../../../lib/official-pdf.server';

export const dynamic = 'force-dynamic';

export function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string }> },
): Promise<Response> {
  return officialPdfResponse(params, 'bn');
}

export function HEAD(): Response {
  return new Response(null, { status: 405, headers: { Allow: 'GET' } });
}
