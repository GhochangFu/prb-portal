// The bodies of the OTP routes of the edit of a submitted application (R1-22 planner decision
// P16). The OTP request takes {} only: the recipient is the mobile number of the account of the
// session, never a key of the body. The verify takes { code } with 6 ASCII digits. Another shape
// gives null (400 bad_request).
import { z } from 'zod';

const otpBody = z.strictObject({});
const verifyBody = z.strictObject({ code: z.string().regex(/^[0-9]{6}$/) });

/** True for the body {} (an object with no own key). */
export function isEditOtpBody(body: unknown): boolean {
  return otpBody.safeParse(body).success;
}

/** The code of the verify body, or null for a body of another shape. */
export function editVerifyCodeOf(body: unknown): string | null {
  const parsed = verifyBody.safeParse(body);
  return parsed.success ? parsed.data.code : null;
}
