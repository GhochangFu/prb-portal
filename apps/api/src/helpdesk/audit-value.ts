// The new_value of the audit event `helpdesk.search` (R1-25, design §14 point 1). The function gets
// no search text, so that no text of a search can come into the audit log.
import type { SearchKind } from './search-input.js';

export function searchAuditValue(
  kind: SearchKind,
  candidateIds: readonly string[],
  more: boolean,
): { kind: SearchKind; resultCount: number; more: boolean; candidateIds: string[] } {
  return { kind, resultCount: candidateIds.length, more, candidateIds: [...candidateIds] };
}
