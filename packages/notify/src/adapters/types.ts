// The interfaces of the send adapters (design 18). An adapter sends 1 message. It throws
// TransientSendError when a later try can correct the error, and PermanentSendError when it cannot.

export interface SmsMessage {
  // '+91' and 10 digits.
  to: string;
  text: string;
  dltTemplateId: string;
  header: string;
  entityId: string;
  // True when the text has a code point above U+007F.
  unicode: boolean;
}

export interface EmailMessage {
  to: string;
  from: string;
  subject: string;
  text: string;
}

export interface SendResult {
  providerMessageId: string;
}

export interface SmsAdapter {
  readonly provider: string;
  send(message: SmsMessage): Promise<SendResult>;
}

export interface EmailAdapter {
  readonly provider: string;
  send(message: EmailMessage): Promise<SendResult>;
}
