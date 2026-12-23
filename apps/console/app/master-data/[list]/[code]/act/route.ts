// POST /master-data/:list/:code/act: the change forms of a row send here (R1-107): the names, the
// state and the commissionerate. See masterAct.
import type { NextRequest } from 'next/server';
import { masterAct } from '../../../../../lib/master-act.server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ list: string; code: string }> },
): Promise<Response> {
  const { list, code } = await params;
  return masterAct(request, list, code);
}
