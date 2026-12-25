// The fixed list of the public routes of the candidate group: the walk of TC-R1-06-58 pins it, and the
// walk of TC-R1-116-20 sends each other route. This file is test support (no test).

// The routes that need no session (TC-R1-06-58).
export const PUBLIC_ROUTES = [
  'GET /health',
  'GET /candidate/v1/meta',
  'POST /candidate/v1/bot-check/challenge',
  'POST /candidate/v1/registration/start',
  'POST /candidate/v1/registration/email',
  'POST /candidate/v1/registration/complete',
  'POST /candidate/v1/session',
  'POST /candidate/v1/password-reset/otp',
  'POST /candidate/v1/password-reset/verify',
  'POST /candidate/v1/password-reset/complete',
  // R1-105: the codes and the completion of a contact change request of the staff.
  'POST /candidate/v1/contact-request/codes',
  'POST /candidate/v1/contact-request/complete',
  // R1-97: the public facts of the published drives.
  'GET /candidate/v1/public/drives',
  // R1-103: the public facts of the published advertisements.
  'GET /candidate/v1/public/advertisements',
  // R1-131: a short link to the official PDF of an advertisement.
  'GET /candidate/v1/public/advertisements/:driveCode/official-pdf',
].sort();
