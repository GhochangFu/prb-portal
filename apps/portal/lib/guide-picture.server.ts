// The answer of GET /drives/<code>/how-to-apply/<file> (R1-144): 1 picture of the guide of a
// published drive. The file name has a part of the hash of the picture, so a new picture has a new
// address, and a browser can keep the old one.
import 'server-only';
import { loadGuidePicture } from './guides.server';
import { loadAdvertisement } from './public-drives.server';

const ONE_DAY = 'public, max-age=86400';

function empty(status: 404 | 503): Response {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function guidePictureResponse(
  params: Promise<{ code: string; file: string }>,
): Promise<Response> {
  const { code, file } = await params;
  const view = await loadAdvertisement(code);
  if (view.status === 'unavailable') return empty(503);
  if (view.status === 'not_found') return empty(404);
  const bytes = await loadGuidePicture(code, file);
  if (bytes === null) return empty(404);
  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/webp',
      'Content-Length': String(bytes.length),
      'Cache-Control': ONE_DAY,
    },
  });
}
