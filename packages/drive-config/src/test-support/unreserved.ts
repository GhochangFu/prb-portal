// The name of the category UR in a draft that starts from a drive file of 2024 (R1-149).
import type { JsonObject } from './versions.js';

interface PickField {
  id: string;
  options?: { code: string; label: { en: string; bn: string } }[];
}

/** Sets the name that a new draft has in place of "General". */
export function setUnreserved(config: JsonObject): void {
  const { fields } = (config.rules as JsonObject).form as { fields: PickField[] };
  const option = fields
    .find(({ id }) => id === 'category')
    ?.options?.find(({ code }) => code === 'G');
  if (option === undefined) {
    throw new Error('the configuration has no category G');
  }
  option.label = { en: 'Unreserved (UR)', bn: 'অসংরক্ষিত (ইউআর)' };
}
