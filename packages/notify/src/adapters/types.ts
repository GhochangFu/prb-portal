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
  // False: the DLT text waits for approval. The relay adapter refuses the message.
  registered: boolean;
}

// The name that a candidate sees as the sender of each e-mail (R1-163), as in the legacy system. The
// address comes from EMAIL_FROM.
export const EMAIL_FROM_NAME = 'West Bengal Police Recruitment Board';

export interface EmailMessage {
  to: string;
  // The address only. The adapters add EMAIL_FROM_NAME.
  from: string;
  subject: string;
  text: string;
  // An own reference of the message (the job ID). An adapter can send it to the provider, so that
  // the operator finds the message there. It is not a duplicate protection.
  reference?: string;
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
