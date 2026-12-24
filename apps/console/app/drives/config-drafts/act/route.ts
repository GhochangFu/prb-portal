// POST /drives/config-drafts/act: the form that starts a configuration draft (R1-108). See draftAct.
import type { NextRequest } from 'next/server';
import { draftAct } from '../../../../lib/draft-act.server';

export function POST(request: NextRequest): Promise<Response> {
  return draftAct(request, null);
}
