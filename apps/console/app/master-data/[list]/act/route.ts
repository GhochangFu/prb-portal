// POST /master-data/:list/act: the add form of a list sends here (R1-107). See masterAct.
import type { NextRequest } from 'next/server';
import { masterAct } from '../../../../lib/master-act.server';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ list: string }> },
): Promise<Response> {
  const { list } = await params;
  return masterAct(request, list, null);
}
