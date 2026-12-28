// The OTP and notification code of the portal (design 5.2, 16, 18).
export { loadNotifyConfig, loadOtpConfig } from './config.js';
export type { NotifyConfig, OtpConfig } from './config.js';
export { NotifyError, PermanentSendError, TransientSendError } from './errors.js';
export type { NotifyErrorCode } from './errors.js';
export { ipLimitKey } from './ip.js';
export { generateOtpCode, otpCodeFor, otpHash, otpHashMatches } from './otp/code.js';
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
export { createFakeSmsAdapter, createMemoryEmailAdapter } from './adapters/fake.js';
export type { FakeControls } from './adapters/fake.js';
export { createAdapters } from './adapters/factory.js';
export { createSmtpEmailAdapter } from './adapters/smtp.js';
export { createZeptomailEmailAdapter } from './adapters/zeptomail.js';
export { createSmsRelayAdapter } from './adapters/sms-relay.js';
export type {
  EmailAdapter,
  EmailMessage,
  SendResult,
  SmsAdapter,
  SmsMessage,
} from './adapters/types.js';
export {
  EMAIL_TEMPLATES,
  SMS_TEMPLATES,
  TEMPLATES,
  checkTemplateUse,
  createTemplateRenderer,
  formatIndianTime,
  templatesFor,
  unregisteredSmsCodes,
  validateTemplates,
} from './templates.js';
export type {
  ApprovedSmsText,
  EmailTemplate,
  SmsPlace,
  SmsTemplate,
  TemplateRegistry,
  TemplateRenderer,
} from './templates.js';
export {
  NOTIFICATION_JOB,
  NOTIFICATION_QUEUE,
  decryptJobPayload,
  encryptJobPayload,
} from './job.js';
export type { EncryptedJobData, JobPayload } from './job.js';
export { createNotifier } from './notifier.js';
export type {
  EnqueueInput,
  NotificationJobOptions,
  NotificationQueue,
  Notifier,
} from './notifier.js';
export { createEmptyRecipientDirectory } from './directory.js';
export type { RecipientDirectory } from './directory.js';
export {
  indianDay,
  otpCooldownKey,
  otpIpHash,
  otpIpCounterKey,
  otpRecipientCounterKey,
  otpRecipientDayCounterKey,
  otpStateKey,
  otpTokenKey,
  windowNumber,
} from './otp/keys.js';
export { createOtpService } from './otp/service.js';
export type { OtpRequestResult, OtpService, OtpTarget, OtpVerifyResult } from './otp/service.js';
export {
  PAIR_ACCOUNT_CODES_LIMIT,
  PAIR_ACCOUNT_COMPLETE_LIMIT,
  PAIR_ACCOUNT_WINDOW_SECONDS,
  PAIR_COOLDOWN_SECONDS,
  PAIR_MAX_TRIES,
  PAIR_REQUEST_SETS_LIMIT,
  PAIR_REQUEST_TRIES_LIMIT,
  createPairedCodeService,
  pairAccountKey,
} from './otp/pair.service.js';
export type { PairTarget, PairedCodeService } from './otp/pair.service.js';
export { createNotificationLogStore } from './log-store.js';
export type { NotificationLogRow, NotificationLogStore } from './log-store.js';
export { MESSAGE_LIMIT, MESSAGE_OBJECT_TYPE, searchMessages } from './message-search.js';
export type { MessageSearchResult, MessageTextState, SavedMessage } from './message-search.js';
export { createNotificationProcessor } from './processor.js';
export type {
  NotificationJob,
  NotificationProcessorDeps,
  NotificationResult,
  NotifyLogger,
} from './processor.js';
export { LOG_POOL_MAX, openNotificationQueue, startNotificationWorker } from './worker.js';
export type { NotificationWorkerDeps } from './worker.js';
