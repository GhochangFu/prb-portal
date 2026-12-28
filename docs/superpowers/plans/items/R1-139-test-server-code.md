# R1-139: the fixed code of the test server

**Goal:** 1 fixed OTP for the candidates on the test server, for the demonstration to the Board with
invented candidates. Production keeps a random code for each request.

**Decision of the project owner (2026-12-28):** "That fixed OTP part will be for the test server as
well, but in production, there will be no fixed OTP. That is supposed to be random." This changes the
rule of R1-05 that no setting fixes a code. The value of the code is a setting of the server. It is
not in the repository.

**Test cases:** [R1-139-test-server-code.test-cases.md](R1-139-test-server-code.test-cases.md)

## What changes

1. `packages/notify/src/config.ts`: the setting `TEST_SERVER_OTP_CODE` (6 digits, not required). With
   `NODE_ENV=production` or no `NODE_ENV`, `loadOtpConfig` refuses it when the host of `PORTAL_ORIGIN`
   does not have the word `test` or `demo`. Development and test also accept a local portal.
2. `packages/notify/src/otp/code.ts`: `otpCodeFor(config, purpose)` gives the fixed code or
   `generateOtpCode()`. The staff password reset always gets a random code.
3. `service.ts` and `pair.service.ts` use `otpCodeFor`. The hash, the life, the tries, the limits and
   the decoys do not change.
4. The OTP service and the candidate group write the warn line `test_server_code_enabled`.
5. `.env.example` and the README tell the setting and its risk.

## What does not change

- The settings names of TC-R1-05-26 (`OTP_FIXED_CODE`, `OTP_MASTER_CODE` and others) still do nothing.
- No route, no database change, no new job.
- The staff login and its second factor.

## Risk

A person who knows the code can pass each OTP step of each candidate on that server. The server has
only invented candidates, and only known addresses can open it. The host rule stops a copy of these
settings on the production portal.
