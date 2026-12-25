// The texts of the page Messages (R1-114). A file of its own: the items that are built at the same
// time change messages.ts.
import { HELPDESK_TEXT } from './messages';

export const MESSAGES_TEXT = {
  title: 'Messages – WBPRB Admin Console',
  heading: 'Messages',
  lead: 'Find the SMS and e-mail messages that the portal sent. We write each search to the audit log.',
  searchHeading: 'Search',
  // The limits of the search, before the form.
  limits:
    'A search by application number finds the messages to the mobile number and the e-mail address that the candidate has now. To find a message to an old number or address, search by that number or address. The search does not find messages from before the portal saved the message text.',
  kindLabel: 'Search by',
  kindOptions: {
    mobile: 'Mobile number',
    email: 'E-mail address',
    application_no: 'Application number',
  },
  valueLabel: 'Search text',
  searchButton: 'Search',
  // The input errors: no value of the person is in a text.
  chooseKind: HELPDESK_TEXT.chooseKind,
  enterText: HELPDESK_TEXT.enterText,
  mobile: HELPDESK_TEXT.mobile,
  email: HELPDESK_TEXT.email,
  applicationNo: HELPDESK_TEXT.applicationNo,
  // The results.
  resultsHeading: 'Results',
  caption: 'Sent messages, newest first',
  columns: {
    queuedAt: 'Time',
    recipient: 'Sent to',
    message: 'Message',
    delivery: 'Delivery',
    template: 'Template',
  },
  channel: { sms: 'SMS', email: 'E-mail' } as Readonly<Record<string, string>>,
  status: { sent: 'Sent', failed: 'Failed', expired: 'Expired, not sent' } as Readonly<
    Record<string, string>
  >,
  other: 'Unknown',
  provider: 'Provider:',
  providerMessageId: 'Provider message ID:',
  errorCode: 'Error code:',
  codeLive: 'Hidden: this message has a code that can still work.',
  codeLiveUntil: (time: string) =>
    `Hidden: this message has a code that can still work. The text shows from ${time}.`,
  notSaved: 'The text of this message was not saved.',
  more: 'There are more messages. Only the newest messages show.',
  emptyTitle: 'No message found',
  emptyBody: 'The portal has no saved message for this search.',
  unknownTitle: 'No application found',
  unknownBody: 'No application has this number. Check the number and try again.',
  failed: HELPDESK_TEXT.searchFailed,
  forbidden: 'You do not have permission for this search.',
  requestId: HELPDESK_TEXT.requestId,
} as const;
