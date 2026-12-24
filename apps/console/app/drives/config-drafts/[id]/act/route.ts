// POST /drives/config-drafts/:id/act: the forms of a configuration draft (R1-108): the names, the
// dates, the edit window, the posts, the fees and the discard. See draftAct.
import type { NextRequest } from 'next/server';
import { draftAct } from '../../../../../lib/draft-act.server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return draftAct(request, id);
}
