// The section whose card shows the saved text after a save (?saved=, R1-78 planner decision P6):
// the Aadhaar number is a row of the personal details, so its 2 texts show in that card.
import type { MessageKey } from '@prb/ui';
import type { EditableSection } from './SectionRead';

const ANCHORS: ReadonlyMap<MessageKey, EditableSection> = new Map<MessageKey, EditableSection>([
  ['profile.saved.personal', 'personal'],
  ['profile.saved.aadhaar', 'personal'],
  ['profile.saved.aadhaarRemoved', 'personal'],
  ['profile.saved.address', 'address'],
  ['profile.saved.addressCategoryUr', 'address'],
  ['profile.saved.education', 'education'],
  ['profile.saved.languages', 'languages'],
]);

/**
 * The section whose card shows the saved text of the key. 'profile.saved.personal',
 * 'profile.saved.aadhaar' and 'profile.saved.aadhaarRemoved' give 'personal';
 * 'profile.saved.address', '.education', '.languages' give their section.
 * undefined or another key gives undefined. Never throws.
 */
export function savedAnchorOf(key: MessageKey | undefined): EditableSection | undefined {
  return key === undefined ? undefined : ANCHORS.get(key);
}
