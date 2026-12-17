// The directory of the accounts. The OTP service asks it only for a password reset (candidate or
// staff): an OTP for a recipient with no account is a decoy that is never sent. The answer of the
// service is the same.
import type { Channel } from './recipient.js';

export interface RecipientDirectory {
  // recipient is the normal form.
  hasAccount(input: { channel: Channel; recipient: string }): Promise<boolean>;
}

// The directory before R1-06: no account exists.
export function createEmptyRecipientDirectory(): RecipientDirectory {
  return {
    hasAccount: () => Promise.resolve(false),
  };
}
