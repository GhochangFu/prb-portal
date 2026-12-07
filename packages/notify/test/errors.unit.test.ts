import { describe, expect, it } from 'vitest';
import { NotifyError, PermanentSendError, TransientSendError } from '../src/index.js';

describe('the errors of @prb/notify', () => {
  it('TC-R1-05-41 (errors) a NotifyError has the code as its message and the template code', () => {
    const error = new NotifyError('unknown_template', 'otp_login_sms');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('NotifyError');
    expect(error.code).toBe('unknown_template');
    expect(error.message).toBe('unknown_template');
    expect(error.template).toBe('otp_login_sms');
    const plain = new NotifyError('invalid_recipient');
    expect(plain.message).toBe('invalid_recipient');
    expect(plain.template).toBeUndefined();
  });

  it('TC-R1-05-48 (errors) a send error has a fixed code; its message is of the adapter', () => {
    const transient = new TransientSendError('provider timeout');
    expect(transient).toBeInstanceOf(Error);
    expect(transient.name).toBe('TransientSendError');
    expect(transient.code).toBe('transient_send_error');
    expect(transient.message).toBe('provider timeout');

    const permanent = new PermanentSendError('mailbox refused');
    expect(permanent).toBeInstanceOf(Error);
    expect(permanent.name).toBe('PermanentSendError');
    expect(permanent.code).toBe('permanent_send_error');
    expect(new PermanentSendError().message).toBe('');
  });

  // Owner decision O15 (lead change L11): a server without TLS is a permanent error with its own
  // code.
  it('TC-R1-05-72 (errors) a permanent send error can have the code smtp_tls_required', () => {
    const error = new PermanentSendError('smtp_tls_required', 'smtp_tls_required');
    expect(error).toBeInstanceOf(PermanentSendError);
    expect(error.code).toBe('smtp_tls_required');
    expect(error.message).toBe('smtp_tls_required');
  });
});
