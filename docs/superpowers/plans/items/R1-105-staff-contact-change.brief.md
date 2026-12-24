# Lead brief: R1-105 Staff change of a lost mobile number or e-mail address

Date: 2026-12-23. The owner gave the start word on 2026-12-23. Work on the branch
`item/R1-105-staff-contact-change` (cut from `main` at `f29167c7`).

**In parallel with R1-97** (draft #127, branch `item/R1-97-orange-navy-pages`): do not change its files if there is
another way. The new i18n texts go into the same files, so #127 merges first; then take `main` in with a merge
commit. Take the next free number of the central migrations at that time.

## Problem

A candidate changes the mobile number with a code from the old number and a code from the new one (design
§7). A password reset also sends its code to the old number. A candidate who lost the number, and the
password or the session, has no way back into the account. The helpdesk (R1-25) is read only. A second
account is not a way out: the e-mail address is in use, and the duplicate check finds the person.

## Owner decisions of 2026-12-23

1. **1 PRB admin alone** makes the change. No second person approves it. (The lead recommended 2 persons.)
2. **The candidate confirms with codes**: 1 to the new mobile number and 1 to the e-mail address, entered by the
   candidate in the portal. Staff never see, hear or enter a code.
3. The old number and the e-mail get a warning message at once.
4. **Both lost: the same online process.** The PRB admin checks copies of the documents that the candidate
   sent, and enters a new number and a new e-mail address. The 2 codes go to the 2 new values. (The lead
   recommended a check in person.)
5. **Wait of 24 hours when both are lost**, between the warning and the first possible completion. No wait when
   only 1 of them is lost.

These decisions change design §7 ("A change of mobile number or email needs OTP on the old and the new
value"). Update §7 and §10 in this item.

## The risk of these decisions

In the case "both lost", all codes go to values that 1 staff member entered. So 1 dishonest staff member, or 1
staff member who accepts false documents, can move an account to another person. The item cannot remove
this risk. It must make it visible and limit it:

- the warning goes to the old number **and** the old e-mail address before the change can complete;
- the super admin sees a list of all changes, with "both lost" marked, and can cancel an open one;
- each PRB admin has a limit of changes for each day (a setting; the planner proposes the number);
- the audit log has each step with the staff member, and the change shows in the detail of the candidate;
- a change is refused for an account that is on hold or linked as a duplicate, until that case is decided.

## Flow

1. The PRB admin finds the candidate in the helpdesk search and opens "Change contact details".
2. The PRB admin selects what is lost, enters the new value or values, the kind of proof, its reference and a
   reason. The page shows the name, the date of birth and the registration number to compare with the proof.
3. The server checks that each new value is valid and not used by another account. It stores the request with the
   state `waiting`, and sends the warnings and a message to the candidate with the portal address. The
   message has no code and no secret link.
   When both are lost, the request is `waiting` for 24 hours: the server sends no code and completes nothing before
   that time, on the service clock. The console and the message to the candidate show the time.
4. The candidate opens "I have a contact change request" from the log-in page, enters the registration number and
   the date of birth, gets the 2 codes and enters them. The answer never shows whether a request or an account exists.
5. With 2 correct codes the server changes the value or values in 1 transaction, ends all sessions, deletes the device
   trust, and sends the notices. The candidate then sets a new password with the normal reset.
6. A request ends after a time limit (proposal: 72 hours), at a cancel, or when the candidate logs in and
   selects "This was not me".

## Points to take care of

- New permission `candidate.contact_change` for PRB admin and super admin. A helpdesk user (PRB user) does not see the action.
  StaffGuard checks it for each request, and the actor must have a recent second factor.
- Reuse `updateContact` of `packages/accounts/src/store.ts`, the OTP service, `withAudit`, the notices of
  `apps/api/src/account/notices.ts` and the bot check. The normal change by the candidate stays as it is.
- 1 open request for each account. A second request, a parallel self-service change and a changed old value make the open request
  invalid.
- Limits for the public steps: for each address, each account and each request. Same answer and same time for
  a wrong registration number, a wrong date of birth and no request.
- No mobile number, e-mail address, code or proof reference in a log line or a URL. The audit log shows the
  values masked. Copies of documents are **not** uploaded to this tool: only the kind and the reference.
- New central migration for the request table, with the state changes only through its functions, and a grant only for the API role.
- Messages in English only (owner decision of 2026-12-23; before: English and Bengali). The portal pages stay in both
  languages. The SMS texts need DLT templates from the Board.
- A submitted application keeps its snapshot. Admit cards and later messages must use the new number: check each
  reader of the number.

## Open owner questions (recommendation first)

1. Kinds of proof: (a) the Board gives the list (point 10 of the document of drafts for the Board; the answer is open), and the tool shows it as a
   fixed list; (b) free text.
2. Exception to the 24 hours when a drive closes before the end of the wait: (a) no exception, and the console tells
   the PRB admin so; (b) yes, with the approval of the super admin.

## Not in scope

A public form where the candidate asks for the change, a change of the name, the date of birth or the state of residence, an upload of
proof documents, and SMS sending through a real gateway (own item, blocks this one in production).

## Process

`docs/process/delivery.md`: test-designer (TC-R1-105-nn), item-planner, TDD, item gate with the security review as its
main part, 19 checks, draft pull request. Never push to `main`, never force-push, never merge.
