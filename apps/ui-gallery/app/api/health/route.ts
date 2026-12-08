// Health of the gallery: the Playwright config waits for this route before the tests start.
export const dynamic = 'force-dynamic';

export function GET(): Response {
  return Response.json({ status: 'ok', app: 'ui-gallery' });
}
