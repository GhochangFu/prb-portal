import type { Metadata } from 'next';
import type { ReactElement } from 'react';
import {
  policyMetadata,
  policyPage,
  type PolicyProps,
} from '../../../../components/text-page/pages';

// Each answer has the nonce of its request, and no cache keeps it.
export const dynamic = 'force-dynamic';

export function generateMetadata(props: PolicyProps): Promise<Metadata> {
  return policyMetadata(props, 'bn');
}

export default function BengaliPolicyPage(props: PolicyProps): Promise<ReactElement> {
  return policyPage(props, 'bn');
}
