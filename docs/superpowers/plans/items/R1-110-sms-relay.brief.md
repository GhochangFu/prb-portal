# R1-110 addendum: SMS through the relay, with the approved DLT texts

Date: 2026-12-23. It replaces the parts of the R1-110 brief that are different.

## Decisions

1. SMS goes through the relay of the owner's company (request of the company team). It replaces the direct call.
2. The portal uses the approved DLT texts. Only 1 new text goes for approval.
3. English only for SMS and e-mail. No message has a password.

## Relay

`POST <base>/api/Notification/send-smsserv-php`, JSON:

```json
{
  "Data": {
    "senderId": "WBPRBR#<DLT template ID>#implicit",
    "template_id": null,
    "message": "<the approved text with its values>",
    "mobileNumbers": "<number>"
  }
}
```

- Test base address: `https://eiipl-notification-test.azurewebsites.net`. Legacy production code:
  `https://eiipl-notification.azurewebsites.net` (the team must confirm it).
- No login. The relay permits only the IP addresses on its list: the worker needs a fixed outgoing IP address (R1-32).
- Answer, from the legacy classes, not from a document: `status` (`OK` = accepted), `msgid`, `message`, `data[]` with
  `id`, `mobile`, `status`.
- The example of the team has 10 digits in the number. The legacy code sends `91` and 10 digits.
- The vendor ID and the entity ID are not necessary.

## Texts

| Message of the portal                                | Approved text      | DLT template ID     | Values                                        |
| ---------------------------------------------------- | ------------------ | ------------------- | --------------------------------------------- |
| OTP, all purposes                                    | WBPRB_OTP_VALIDATE | 1207166005457296983 | code; end time                                |
| Registration complete                                | WBPRB_ACC_         | 1207166005430640863 | registration number; `as chosen by you`       |
| Application complete, or changed in the edit window  | WBPRB_APPLSUB      | 1207166005441553170 | application number                            |
| Password changed                                     | WBPRB_newpwd       | 1207166005406234130 | registration number; `now active`             |
| Contact details changed; staff change: warning, done | WBPRB_ACC_ALERT    | waits for approval  | `contact details`; `requested` or `completed` |
| Staff change: how to confirm                         | none, e-mail only  |                     |                                               |

Take the exact words from the approved list. Until WBPRB_ACC_ALERT has its ID, only the e-mail goes out for it, the action
of the candidate does not fail, and `notification_log` has 1 clear state.

## Work

- Pull request 1 (ZeptoMail) does not change.
- Package 3, the relay adapter, is pull request 2 on `item/R1-110-sms-relay`: `SMS_ADAPTER=relay`, the `https:` base address
  in a setting with no default, 1 try, no redirect, a time limit, a separate code for 403, no retry after a 2xx answer that
  is not `OK`, and no number, text or code in a log. Tests use a local stub server.
- Package 2, the texts, waits for the merge of R1-105, because both change `packages/notify/src/templates.ts`. Permit 1 DLT ID
  for more than 1 message when the header and the text are the same.
- Risks for the pull request: the IP list is the only protection of the relay, and the relay sees each OTP.
