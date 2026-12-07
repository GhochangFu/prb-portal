// The OTP and notification code of the portal (design 5.2, 16, 18).
export { loadNotifyConfig, loadOtpConfig } from './config.js';
export type { NotifyConfig, OtpConfig } from './config.js';
export { NotifyError, PermanentSendError, TransientSendError } from './errors.js';
export type { NotifyErrorCode } from './errors.js';
export { ipLimitKey } from './ip.js';
export { generateOtpCode, otpHash, otpHashMatches } from './otp/code.js';
export type { OtpHashInput } from './otp/code.js';
export {
  CHANNELS,
  PUBLIC_PURPOSES,
  PURPOSES,
  maskRecipient,
  normalizeRecipient,
  recipientHash,
  smsAddress,
} from './recipient.js';
export type { Channel, Purpose } from './recipient.js';
