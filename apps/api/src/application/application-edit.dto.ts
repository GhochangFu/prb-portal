// The bodies of the OTP routes of the edit of a submitted application (R1-22 planner decision
// P16, owner answer Q5 (b) of 2026-12-18). The OTP request takes {} only: the recipients are the
// mobile number and the e-mail address of the account of the session, never a key of the body. The
// verify takes { channel, code }: the channel 'sms' or 'email' and 6 ASCII digits. Another shape
// gives null (400 bad_request).
import { z } from 'zod';

const otpBody = z.strictObject({});
const verifyBody = z.strictObject({
  channel: z.enum(['sms', 'email']),
  code: z.string().regex(/^[0-9]{6}$/),
});

/** The verify body: the channel of the code and the code. */
export interface EditVerifyBody {
  channel: 'sms' | 'email';
  code: string;
}

/** True for the body {} (an object with no own key). */
export function isEditOtpBody(body: unknown): boolean {
  return otpBody.safeParse(body).success;
}

/** The channel and the code of the verify body, or null for a body of another shape. */
export function editVerifyBodyOf(body: unknown): EditVerifyBody | null {
  const parsed = verifyBody.safeParse(body);
  return parsed.success ? parsed.data : null;
}
