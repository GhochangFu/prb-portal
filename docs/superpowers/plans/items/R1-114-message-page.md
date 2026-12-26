# R1-114 Message page in the admin console: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff search the saved messages by mobile number, e-mail address or application number. An OTP code shows only after it ended. Each search writes 1 audit event.

**Architecture:** `packages/notify` gets 1 read of `notification_log`; its SQL hides a live code. The admin group gets 1 route, `POST /admin/v1/messages/search`, in `withAudit`. The console gets the page `/messages` and the handler `POST /messages/search`. There is no migration.

**Tech Stack:** TypeScript, NestJS, Kysely (`sql` tag only), PostgreSQL 16, Next.js, Vitest, Testcontainers, Playwright.

**Spec:** the [brief](R1-114-message-page.brief.md) (L1 to L17) and design §10, §14, §16 and §18. The cases are in the [test-case file](R1-114-message-page.test-cases.md).

## Global Constraints

- No dynamic SQL. Only `packages/notify/src` names `notification_log`.
- No search text, recipient, subject, text or code in a URL, a log line, an error, a metric or an audit event.
- All times come from the service clock (`runtime.now()`).
- The name of a test starts with the test-case ID. The `test(red)` commit comes before the code commit.
- R1-131 and R1-36 run at the same time: a shared console file gets only the lines that are necessary.

## Interfaces

`packages/notify/src/message-search.ts`:

```ts
export const MESSAGE_OBJECT_TYPE = 'notification_log';
export const MESSAGE_LIMIT = 100;
export type MessageTextState = 'shown' | 'code_live' | 'not_saved';
export interface SavedMessage {
  id: string;
  queuedAt: string; // ISO, UTC
  finishedAt: string;
  channel: Channel;
  templateCode: string;
  recipient: string; // masked
  status: 'sent' | 'failed' | 'expired';
  provider: string;
  providerMessageId: string | null;
  errorCode: string | null;
  subject: string | null;
  text: string | null;
  textState: MessageTextState;
  codeEndsAt: string | null; // the time from which the text shows; only with code_live
}
export function searchMessages(
  db: Kysely<unknown> | Transaction<unknown>,
  recipients: readonly string[], // in normal form
  now: Date,
): Promise<{ items: SavedMessage[]; more: boolean }>;
```

The route answers `{ kind, applicationFound, more, items: SavedMessage[] }`.

## Tasks

- [ ] **Task 1: Permission.** `packages/staff/src/catalogue.ts`. Cases 01 and 02.
- [ ] **Task 2: Read.** `packages/notify/src/message-search.ts` and `index.ts`. Test: `packages/notify/test/message-search.test.ts`. Cases 03 to 13.
- [ ] **Task 3: Route.** `apps/api/src/messages/` (`messages.module.ts`, `messages.controller.ts`, `messages.service.ts`), and 1 line in `groups.ts`. Tests: `apps/api/test/messages*.test.ts`, and the route lists of `staff-routes` and `security-routes`. Cases 14 to 30, and 41 in `packages/repo-tests/src/message-search.test.ts`.
- [ ] **Task 4: Console, view and handler.** `packages/ui/src/console/text.ts`, `lib/navigation.ts`, `lib/staff-text.ts`, `lib/form-token.server.ts`, `lib/admin-api.client.ts` (small changes). New: `lib/message-view.ts`, `lib/message-api.server.ts`, `app/messages/page.tsx`, `app/messages/search/route.ts`, `components/messages/`. Cases 31 to 36.
- [ ] **Task 5: Browser.** `apps/console/e2e/admin/messages.spec.ts` and `messages-shots.spec.ts`, with the pictures in `docs/ux/screens/r1-114/`. Cases 37 to 40.
- [ ] **Task 6: Documents and checks.** README, design §10, §16 and §18, the report of the security test, ROADMAP. Case 42. Then coverage, lint, types, format, the item gate and the draft pull request.

## Review Focus

- The code of a live OTP never leaves the database. TC-R1-114-04 to 07 and TC-R1-114-30 pin it.
- No person sees a message without an audit event. TC-R1-114-25 to 27 pin it.

## Owner questions

- **Q1** Which roles search the messages?
- **Q2** Does an application number also find the messages to the old mobile number and e-mail address?
- **Q3** Are 100 messages with no next page sufficient?
- **Q4** Can the search also find messages to staff?

## Owner answers (2026-12-26)

- **Q1** Super admin and PRB admin can search. A PRB user needs a grant.
- **Q2** An application number does not find messages to old contact values. Staff search by the old value.
- **Q3** The newest 100 messages are sufficient, with a notice when there are more.
- **Q4** The search can also find messages to staff.
- **Q5** The owner accepts the open finding of the item gate: the browser tests TC-R1-114-37 to TC-R1-114-40
  are in the same commit as the page. They fail without the page and pass with it.
