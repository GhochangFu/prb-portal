import type { ReactElement } from 'react';
import { applyPage } from '../../../../../components/apply/ApplyScreen';

// Each answer is made for the session of the request, and no cache keeps it. The page only reads.
export const dynamic = 'force-dynamic';

export default async function BengaliApplyPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}): Promise<ReactElement> {
  const { code } = await params;
  const { section } = await searchParams;
  return applyPage('bn', code, typeof section === 'string' ? section : undefined);
}
