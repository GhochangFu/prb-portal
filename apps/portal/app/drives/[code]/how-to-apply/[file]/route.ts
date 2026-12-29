// GET /drives/<code>/how-to-apply/<file> (R1-144): 1 picture of the guide. The page in Bengali uses
// the same address.
import { guidePictureResponse } from '../../../../../lib/guide-picture.server';

export const dynamic = 'force-dynamic';

export function GET(
  _request: Request,
  { params }: { params: Promise<{ code: string; file: string }> },
): Promise<Response> {
  return guidePictureResponse(params);
}
