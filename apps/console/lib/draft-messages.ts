// The texts of the configuration drafts (R1-108), in the shape of MASTER_TEXT. A file of its own:
// messages.ts does not change. No message shows a code of the API or a detail (§16).

// The labels of the fields. The key is the name of the field.
const LABELS = {
  'names-nameEn': 'English name',
  'names-nameBn': 'Bengali name',
  'names-advertisementNo': 'Advertisement number',
  'dates-opensAt': 'Opening time (IST)',
  'dates-closesAt': 'Closing time (IST)',
  'dates-ageReferenceDate': 'Age reference date',
  'edit-window-enabled': 'Edit window',
  'edit-window-opensAt': 'Edit window opens (IST)',
  'edit-window-closesAt': 'Edit window closes (IST)',
  'edit-window-maxEdits': 'Number of edits',
  'fees-enabled': 'e-Sahaj channel',
  'fees-chargePaise': 'e-Sahaj charge',
} as const;

export const DRAFT_TEXT = {
  errorPrefix: 'Error: ',
  pageTitle: (name: string) => `${name} – WBPRB Admin Console`,
  // The list of the drafts.
  listHeading: 'Configuration drafts',
  listCaption: 'Open drafts',
  driveColumn: 'Drive',
  nameColumn: 'Name',
  versionLabel: 'Version',
  sourceLabel: 'Source',
  sourceOf: (code: string, version: number) => `${code} version ${String(version)}`,
  lastWriter: 'Last writer',
  lastChange: 'Last change',
  emptyTitle: 'No open drafts',
  startHelp:
    'To start a draft, open a version of a drive and select "Make a draft from this version".',
  readHelp: 'A super admin starts a draft from a version of a drive.',
  makeDraft: 'Make a draft from this version',
  // The start page.
  startHeading: 'Start a draft',
  startLead: (source: string) =>
    `The draft starts as a copy of ${source}. The word "General" for the category becomes "Unreserved (UR)".`,
  startHint:
    'Keep the code to make the next version of this drive. Type a new code to make a new drive. The code of a draft never changes.',
  startButton: 'Start the draft',
  noTestCandidates: 'This version has no test candidates. You cannot copy it.',
  backToVersion: 'Back to the version',
  // The page of a draft.
  draftHeading: (code: string) => `Draft of ${code}`,
  backToList: 'Back to the configuration drafts',
  detailsHeading: 'Draft details',
  driveCodeLabel: 'Drive code',
  state: 'State',
  states: {
    open: 'Open',
    sent: 'Sent for the record',
    recorded: 'Recorded',
    discarded: 'Discarded',
  },
  discardedBy: 'Discarded by',
  discardedOn: 'Discarded on',
  unknown: 'Unknown',
  notSet: 'Not set',
  namesHeading: 'Names and advertisement number',
  datesHeading: 'Dates',
  editWindowHeading: 'Edit window',
  postsHeading: 'Posts',
  noPosts: 'This configuration has no posts.',
  feesHeading: 'Fees',
  // The forms of a draft.
  revision: 'Revision',
  formsHelp:
    'Each part has its own save button. Save a part before you change the next one: a save keeps only the values of its part.',
  savedValue: (text: string) => `Saved value: ${text}`,
  saveNames: 'Save the names',
  saveDates: 'Save the dates',
  saveEditWindow: 'Save the edit window',
  savePosts: 'Save the posts',
  saveFees: 'Save the fees',
  editWindowHint: 'In the edit window a candidate can change a submitted application.',
  esahajHint: 'With "Yes", a candidate can also apply at an e-Sahaj kiosk.',
  maxEditsHint: 'How many times a candidate can change the application, from 1 to 10.',
  datesHelp:
    'The times are Indian time (IST). The age of a candidate is the age on the age reference date.',
  postsHelp:
    'A code has English letters, digits and underscores. A new post has no seats: type them on the page of the seat matrix.',
  postLegend: (row: number) => `Post ${String(row)}`,
  addPost: 'Add a post',
  removePost: (row: number) => `Remove post ${String(row)}`,
  postStepsHelp:
    '"Add a post" and "Remove" also save the values that you typed. A removed post loses its entry in the seat matrix.',
  feesHelp:
    'Type each amount in rupees, for example 150 or 20.50. Type 0 for no fee. A technical person must change which candidates a fee row is for.',
  feeLegend: (row: number, id: string) => `Fee row ${String(row)}: ${id}`,
  // An error in the list at the top: the name of the input, then the sentence.
  errorAt: (label: string, text: string) => `${label} – ${text}`,
  // The warnings of a draft.
  warningsTitle: 'Look at these points before you go on',
  warnings: {
    closes_in_past: 'The closing time is in the past.',
    edit_window_no_fields:
      'The edit window names no field, so a candidate cannot change an application in it. A technical person must add the fields.',
    source_years:
      'The opening time or the age reference date is not the one of the source. The form fields and the rules can have fixed years of the source, for example the last year of passing. A technical person must check them.',
  },
  // The corrigendum (design §8.4), for version 2 or higher.
  corrigendumHeading: 'Corrigendum',
  corrigendumLead:
    'This drive already has a version. If the drive is open, this draft is a corrigendum: a change to the published rules. The steps are:',
  corrigendumSteps: [
    'A super admin makes the new version, and a second person approves it.',
    'The system checks all drafts and all submitted applications against the new version. It lists the applications that are not eligible now, and the fee differences.',
    'A PRB admin checks the list and approves it. The system changes nothing before this approval.',
    'The system applies the result and tells each candidate on the list by SMS and email.',
    'Each application keeps its original version and the result of the new check.',
  ],
  corrigendumLimit: 'The system cannot yet apply a corrigendum to the applications (R1-54).',
  // The check of a draft.
  checkHeading: 'Check',
  checkHelp:
    'The check tests the configuration and runs each test candidate. It does not change the draft.',
  checkLink: 'Check the draft',
  checkAgain: 'Check the draft again',
  checkRevision: (revision: number) =>
    `This result is for revision ${String(revision)} of the draft.`,
  checkTitles: {
    passed: 'The check passed',
    failed: 'The check did not pass',
    invalid_config: 'The configuration has errors',
    invalid_file: 'The file of the test candidates has errors',
  },
  checkPassed: 'The configuration has no errors, and each test candidate has the expected result.',
  checkResultsChanged: (failed: string, total: string) =>
    `${failed} of ${total} test candidates have another result than the expected one.`,
  checkAccept: 'A person must accept each changed result.',
  checkGaps:
    'Some groups of candidates have no age band or no fee row. A technical person must correct this.',
  checkNotRun: 'The test candidates did not run.',
  checkChanged: 'The draft changed during the check. Check the draft again.',
  checkUnavailable: 'The check cannot be done now. The draft did not change. Try again later.',
  candidatesHeading: 'Test candidates',
  candidatesTotal: 'Candidates in the test',
  candidatesPassed: 'Passed',
  candidatesFailed: 'Failed',
  candidatesGaps: 'Groups of candidates with no age band or no fee row',
  generalErrors: 'Errors that this page cannot correct',
  basicErrors: 'Errors in the basic data',
  samePrefix: (drive: string, start: string) =>
    `The application numbers of this drive and of ${drive} both start with ${start}, so 2 applications can have the same number. The start comes from the drive code and the year of the opening time.`,
  // The discard of a draft.
  discardLink: 'Discard this draft',
  discardLead:
    'A discarded draft is closed. You cannot change it or open it again. The drive code is then free for a new draft.',
  discardButton: 'Discard the draft',
  discardReasonHint: 'The audit log keeps the reason.',
  discardClosed: 'This draft is not open. You cannot discard it.',
  // The parts with no form.
  otherPartsHeading: 'Other parts of the draft',
  otherPartsLink: 'Show the other parts',
  otherPartsRule:
    'A technical person must change the rules, the form fields, the documents and the declarations until the full editor (R1-30) is built.',
  backToDraftPage: 'Back to the draft',
  ageBands: 'Age bands',
  eligibilityRules: 'Eligibility rules',
  sections: 'Form sections',
  fields: 'Form fields',
  documents: 'Documents',
  declarations: 'Declarations',
  seatMatrix: 'Seat matrix',
  noAgeBands: 'This configuration has no age bands.',
  noEligibilityRules: 'This configuration has no eligibility rules.',
  noSections: 'This configuration has no form sections.',
  noFields: 'This configuration has no form fields.',
  noDocuments: 'This configuration has no documents.',
  noDeclarations: 'This configuration has no declarations.',
  noSeatMatrix: 'This configuration has no seat matrix.',
  seatMatrixHidden:
    'The page shows the seat matrix after the errors of the check of this draft are corrected.',
  idColumn: 'ID',
  minAge: 'Lowest age',
  maxAge: 'Highest age',
  condition: 'Has a condition',
  sectionColumn: 'Section',
  typeColumn: 'Type',
  requiredColumn: 'Required',
  notFutureColumn: 'Not in the future',
  captionColumn: 'Caption',
  detailsColumn: 'Details',
  englishText: 'English text',
  bengaliText: 'Bengali text',
  none: 'None',
  yes: 'Yes',
  no: 'No',
  labels: LABELS,
  // The fields of a row, after the number of the row.
  postRow: (row: number, field: string) => `Post ${String(row)}: ${field}`,
  postLabels: {
    code: 'code',
    nameEn: 'English name',
    nameBn: 'Bengali name',
    total: 'total',
  },
  feeRow: (row: number, field: string) => `Fee row ${String(row)}: ${field}`,
  feeLabels: {
    id: 'ID',
    applicationFee: 'application fee',
    processingCharge: 'processing charge',
  },
  // The seat matrix: the kinds, and the labels of the fields of a post.
  kindsHeading: 'Kinds of horizontal seats',
  kindLegend: (row: number) => `Kind ${String(row)}`,
  kindRow: (row: number, field: string) => `Kind ${String(row)}: ${field}`,
  kindLabels: { code: 'code', nameEn: 'English name', nameBn: 'Bengali name' },
  kindErrors: {
    code: 'Enter a code',
    name: 'Enter the name',
    double: 'Another kind has this code. Enter another code',
  },
  seatMatrixHelp:
    'Type the number of seats of each category. Type 0 for no seat of a category. An empty field of a kind is 0 seats. A save keeps the numbers as you type them. The check then finds the errors.',
  seatMatrixNew: 'This draft has no seat matrix yet. The first save makes it.',
  seatListLead: 'Select a draft to type its seats.',
  seatListClosed: 'You can change the seats of an open draft only.',
  seatPostsFirst:
    'Correct the posts of the draft first: a draft with a seat matrix has 1 or more posts, and each post has a code of its own.',
  seatNoErrors: 'The check found no error in the seat matrix.',
  seatOtherErrors:
    'The draft also has errors that are not of the seat matrix. The page of the draft shows them.',
  seatErrors: 'Errors of the seat matrix',
  saveSeatMatrix: 'Save the seat matrix',
  kindsHelp:
    'Enter 1 kind for each group with horizontal seats, for example ex-servicemen. At most 20 kinds are possible. Save a new kind first: then each post has a field for its seats.',
  noKinds: 'There are no kinds.',
  addKind: 'Add a kind',
  removeKind: (kind: string) => `Remove ${kind}`,
  removeKindSeats: (kind: string, seats: number) =>
    `This removes ${String(seats)} ${seats === 1 ? 'seat' : 'seats'} of ${kind}.`,
  kindStepsHelp: 'Each button also saves the other values of the page.',
  seatPostsHeading: 'Seats of each post',
  seatPostTitle: (name: string, post: string, total: string) => `${name} (${post}): total ${total}`,
  seatPostSum: (seats: string) => `The saved seat matrix has ${seats} seats for this post.`,
  genderSplitLabel: 'This post has seats by gender',
  seatField: (category: string, field: string) => `${category}: ${field}`,
  seatPostName: (post: string) => `Post ${post}`,
  seatMatrixLink: 'Open the seat matrix',
  seatPost: (post: string, field: string) => `Post ${post}: ${field}`,
  seatCell: (post: string, category: string, field: string) =>
    `Post ${post}, ${category}: ${field}`,
  seats: 'seats',
  seatsOf: (kind: string) => `seats of ${kind}`,
  genderSplit: 'seats by gender',
  genderLabels: { M: 'male', F: 'female', T: 'third gender' },
  driveCode: 'Drive code of the draft',
  reason: 'Reason',
  acceptedResults: 'Results to accept',
  // The code of the second factor at the send.
  code: 'Code of your authenticator app',
  codeNeeded:
    'Your last code is older than 5 minutes. Enter the 6-digit code from your authenticator app',
  codeEnrolment: 'Your account has no authenticator app. Sign in again to set it up',
  codeTitle: 'The draft is not sent',
  codeLead: 'Nothing is sent. Enter the code and send the draft again. Your reason stays.',
  codeButton: 'Send',
  // The page of the changed results.
  resultsHeading: 'Changed results',
  resultsLink: 'Open the changed results',
  resultsHelp:
    'Accept a result only when the new result is correct. It is then the expected result. The audit log keeps your reason, and the old and the new value of each result that you accept.',
  noResults: 'Each test candidate has the expected result. There is nothing to accept.',
  resultsErrors:
    'The draft has errors, so there is no list of the changed results. Check the draft and correct the errors first.',
  resultsClosed: 'This draft is not open. You cannot accept a result.',
  candidateColumn: 'Test candidate',
  noteColumn: 'Note',
  changesColumn: 'Changes',
  resultLabels: {
    overall: 'Overall result',
    ageResult: 'Age result',
    bandId: 'Age band',
    limits: 'Age limits',
    rules: 'Rules',
    failedRules: 'Rules that are not met',
    unknownRules: 'Rules with no result',
    fieldErrors: 'Errors of the form',
    fee: 'Fee',
    'fee.rowId': 'Fee row',
    'fee.online': 'Online fee',
    'fee.esahaj': 'e-Sahaj fee',
    visibleFields: 'Fields of the form',
    requiredFields: 'Required fields',
    requiredDocuments: 'Required documents',
    configVersion: 'Version of the rules',
  },
  resultChange: (old: string, next: string) => `old result ${old}, new result ${next}`,
  notTested: 'Not tested',
  toAccept: 'Go to the reason and the buttons',
  acceptHeading: 'Accept results',
  acceptReasonHint: 'The reason is for each result that you accept now.',
  acceptSelected: 'Accept the selected results',
  acceptAll: (count: string) => `Accept all ${count} results`,
  acceptFirst: (count: string) => `Accept the first ${count} results`,
  // The page of the send.
  sendHeading: 'Send the draft',
  sendLink: 'Open the page of the send',
  nextStepsHeading: 'Results and send',
  sendLead: (code: string, version: number) =>
    `The system checks the draft again and records it as version ${String(version)} of ${code}. While the draft waits, nobody can change it.`,
  sendFormHeading: 'Reason and code',
  sendReasonHint: 'The audit log keeps the reason.',
  codeHint: 'Type the code of your authenticator app when your last code is older than 5 minutes.',
  sendAfterCheck: 'You can send the draft after the check passed.',
  sendClosed: 'This draft is not open. You cannot send it.',
  databaseHeading: 'Database of the drive',
  databaseReady: 'The database of the drive is ready.',
  databaseNone: 'An operator must make the database of the drive first:',
  databaseCommand: (code: string) => `pnpm --filter @prb/db cli create-drive ${code}`,
  databaseThen: 'Then send the draft again.',
  databaseNotReady:
    'The database of the drive is not ready. An operator must read entry 28 of the runbook.',
  // A version of the drive that the draft does not contain.
  newerTitle: 'This drive has a newer version',
  newerChanges: (source: number, from: number, to: number) =>
    `This draft comes from version ${String(source)}. It does not contain the changes of ${
      from === to ? `version ${String(to)}` : `versions ${String(from)} to ${String(to)}`
    }.`,
  compareLink: (from: number, to: number) =>
    `Compare version ${String(from)} and version ${String(to)}`,
  moveHelp: (version: number) =>
    `Version ${String(version)} is recorded, so this draft needs the next version number. It keeps each value that you typed. Check it again before you send it.`,
  moveButton: (version: number) => `Bring to version ${String(version)}`,
  newerOther: (version: number) =>
    `Version ${String(version)} of this drive exists now. Discard this draft and start a new one from version ${String(version)}.`,
  openVersion: (version: number) => `Open version ${String(version)}`,
  // The state of the newest request.
  requestHeading: 'Record of the draft',
  requestReload: 'Show the state again',
  cancelHelp: 'You can cancel the send until the record starts. The draft is then open again.',
  cancelButton: 'Cancel the send',
  cancelStored: (version: number) =>
    `Version ${String(version)} is recorded, so nobody can cancel the send. The system ends the request in some minutes.`,
  // The notices after an action.
  notices: {
    started: 'The draft is started.',
    exists: 'This drive already has an open draft. The page shows this draft.',
    closed: 'This draft is not open. Nothing changed.',
    discarded: 'The draft is discarded.',
    'names-saved': 'The names and the advertisement number are saved.',
    'dates-saved': 'The dates are saved.',
    'edit-window-saved': 'The edit window is saved.',
    'posts-saved': 'The posts are saved.',
    'fees-saved': 'The fees are saved.',
    'seat-matrix-saved': 'The seat matrix is saved.',
    'accept-saved': 'The results are accepted.',
    'send-saved': 'The draft is sent. This page shows the result of the record.',
    'cancel-saved': 'The send is cancelled. The draft is open again.',
    'next-version-saved': 'The draft has the next version number now.',
    changed:
      'Another person changed this draft after you opened the page. Your action is not done. Look at the draft, then try again.',
    'send-closed':
      'The send cannot be cancelled now: the record started, the version is recorded, or a newer send is there. Nothing changed.',
    'version-free': 'The version of this draft is still free. Nothing changed.',
    'drive-exists':
      'This drive has a version now, and this draft comes from another drive. Discard this draft and start a new one from the last version of this drive.',
  },
  // The refusals of a start, beside the field of the drive code.
  startErrors: {
    code_invalid:
      'Enter a drive code with 1 to 53 characters: a small letter first, then small letters, digits and underscores',
    drive_exists: 'This drive already has a version. Start the draft from the last version of it',
    version_not_found: 'The source version is not there. Select a version again',
    test_candidates_missing: 'This version has no test candidates. You cannot copy it',
    open_limit: 'There are too many open drafts. Discard a draft that you do not need',
    day_limit: 'You started too many drafts in the last 24 hours. Try again later',
  },
  // The values that the console cannot send.
  formErrors: {
    amount_invalid:
      'Enter an amount in rupees from 0 to 1000000, with 2 decimal places at most and no comma',
    not_a_number: 'Enter a number with the digits 0 to 9, with no comma',
    no_result: 'Select 1 or more results',
  },
  // The refusals of the admin group with a text of their own. Nothing changed.
  refusals: {
    not_acceptable:
      'The draft has errors, so no result can be accepted. Check the draft and correct the errors first.',
    result_unknown:
      'A selected result is not in the list of the changed results now. Open the list again.',
    not_passed: 'The check of the draft did not pass, so the draft is not sent. Check the draft.',
    send_limit: 'You sent too many drafts in the last 24 hours. Try again later.',
  },
  reasonErrors: {
    reason_required: 'Enter the reason',
    reason_too_long: 'The reason must be 1000 characters or fewer',
  },
  // The plain pages of a refused save and of a conflict.
  formRefusedTitle: 'The values are not saved',
  formRefused: 'Nothing is saved. Correct these values. This page shows each value that you typed.',
  acceptRefusedTitle: 'The results are not accepted',
  actionRefusedTitle: 'The action is not done',
  actionRefused: 'The system did not accept the action. Nothing changed.',
  saveRefusedTitle: 'The values are not saved',
  saveRefused:
    'The system did not accept the values. Nothing is saved. This page shows each value that you typed.',
  conflictTitle: 'This draft changed after you opened it',
  conflict: (name: string, time: string) =>
    `${name} changed this draft on ${time}. Your values are not saved. Compare the values, then open the draft and type your changes again.`,
  conflictUnknown:
    'The draft changed after you opened the page. Your values are not saved. Open the draft and type your changes again.',
  unknownPerson: 'Another person',
  backToDraft: 'Go back to the draft',
  // The newest request of a draft: its state, and the result for each code of the recorder.
  requestTitles: {
    queued: 'The draft waits for the record',
    running: 'The system records the draft now',
    recorded: 'The draft is recorded',
    refused: 'The draft was not recorded',
    failed: 'The draft was not recorded',
    cancelled: 'The send was cancelled',
  },
  requestSent: (name: string, time: string) => `${name} sent the draft on ${time}.`,
  requestWaits: (minutes: number) =>
    minutes < 1
      ? 'Waits for less than 1 minute.'
      : `Waits for ${String(minutes)} ${minutes === 1 ? 'minute' : 'minutes'}.`,
  requestRecorded: (version: number) => `Version ${String(version)} is recorded.`,
  requestReopened: 'The draft is open again. Nothing is recorded.',
  requestWho: (who: string) => `Who does this: ${who}.`,
  requestExpected: (version: number) => `The next version of the drive is ${String(version)}.`,
  requestUnknown: 'The draft was not recorded. Give the request ID to the technical team.',
  requestId: (id: string) => `Request ID: ${id}`,
  requestResults: {
    draft_not_sent: {
      what: 'The draft was not in the state "sent" when the record started.',
      next: 'Look at the draft, then send it again.',
      who: 'a super admin',
    },
    content_too_large: {
      what: 'The configuration or the file of the test candidates is too large.',
      next: 'Make the draft smaller, then send it again.',
      who: 'the technical team',
    },
    content_changed: {
      what: 'The draft is not the one that was sent.',
      next: 'Check the draft and send it again. Tell the technical team if this occurs 2 times.',
      who: 'a super admin',
    },
    requester_not_allowed: {
      what: 'The person who sent the draft is not an active super admin now.',
      next: 'Another person must send the draft.',
      who: 'an active super admin',
    },
    drive_code_reserved: {
      what: 'The drive code is reserved.',
      next: 'Discard this draft and start one with another drive code.',
      who: 'a super admin',
    },
    not_editable_changed: {
      what: 'The draft has a change in a part that the console cannot change.',
      next: 'Start a new draft. Tell the technical team.',
      who: 'the technical team',
    },
    invalid_config: {
      what: 'The configuration has errors.',
      next: 'Check the draft, correct the errors and send it again.',
      who: 'a super admin',
    },
    test_candidates_missing: {
      what: 'The draft has no test candidates.',
      next: 'Start a new draft from a version with test candidates.',
      who: 'a super admin',
    },
    test_candidates_failed: {
      what: 'A test candidate has another result than the expected one.',
      next: 'Check the draft, look at the changed results and send it again.',
      who: 'a super admin',
    },
    check_timeout: {
      what: 'The check took too long.',
      next: 'Send the draft again. Tell the technical team if this occurs 2 times.',
      who: 'a super admin',
    },
    drive_not_found: {
      what: 'The drive has no database.',
      next: 'Make the database of the drive (the page of the send has the command). Then a super admin sends the draft again.',
      who: 'an operator',
    },
    drive_not_ready: {
      what: 'The database of the drive is not ready.',
      next: 'Read entry 28 of the runbook. Then a super admin sends the draft again.',
      who: 'an operator',
    },
    version_conflict: {
      what: 'This version of the drive is recorded with another content.',
      next: 'Bring the draft to the next version, check it and send it again.',
      who: 'a super admin',
    },
    version_gap: {
      what: 'The version of the draft is not the next version of the drive.',
      next: 'Bring the draft to the next version, or start a new draft from the last version.',
      who: 'a super admin',
    },
    too_many_attempts: {
      what: 'The record stopped too many times.',
      next: 'Read the log of the recorder. Then a super admin sends the draft again.',
      who: 'the technical team',
    },
  },
  // The errors of the check: 1 sentence for each code.
  checkErrors: {
    missing: 'Enter a value.',
    missing_label: 'Enter the text.',
    invalid_value: 'The value is not valid.',
    too_long: (max: string) => `The text is too long. It can have ${max} characters at most.`,
    too_long_unknown: 'The text is too long.',
    not_nfc: 'The text has characters in a form that is not standard. Save the text again.',
    invalid_date: 'Enter a date that is in the calendar.',
    invalid_datetime: 'Enter a date and a time.',
    invalid_timezone: 'The time must be Indian time (IST).',
    closes_before_opens: 'The closing time must be after the opening time.',
    edit_before_close:
      'The edit window must open after the closing time of the drive. Correct one of the 2 times.',
    reference_date_mismatch:
      'The age rules use another reference date. Save the dates again to correct this.',
    duplicate_code: 'Another post has this code. Each post must have its own code.',
    esahaj_channel_mismatch:
      'The e-Sahaj charge of a fee row is not the e-Sahaj charge of the drive. Save the fees again to correct this.',
    seat_total_mismatch: (total: string, seats: string) =>
      `The total of the post is ${total}, but the seat matrix has ${seats} seats. Correct the total or the seat matrix.`,
    seat_post_missing: (post: string) =>
      `The post "${post}" has no seats in the seat matrix. Type them and save the seat matrix.`,
    seat_post_unknown:
      'The seat matrix has seats of a post that is not in the list of the posts. A save of the seat matrix removes them.',
    seat_post_duplicate:
      'The seat matrix has the seats of a post 2 times. Save the seat matrix again to correct this.',
    seat_matrix: 'The seat matrix is not complete. Type the seats and save the seat matrix.',
    seat_kinds: 'The list of the kinds is not valid. At most 20 kinds are possible.',
    seat_kind_code: 'Enter a code with 1 to 32 letters, digits and underscores.',
    seat_kind_double: 'Another kind has this code. Each kind must have its own code.',
    seat_missing: 'Enter the number of seats. Type 0 for no seat.',
    seat_number: 'Enter a whole number from 0 to 1000000.',
    unknown_horizontal_kind:
      'This cell has seats of a kind that is not in the list of the kinds. Add the kind again, or save the seat matrix to remove these seats.',
    horizontal_above_vertical: (max: string) =>
      `The seats of this kind are more than the ${max} seats of the category.`,
    horizontal_sum_above_vertical: (max: string) =>
      `The seats of all kinds together are more than the ${max} seats of the category.`,
    gender_split_mismatch: (seats: string, sum: string) =>
      `The category has ${seats} seats, but the seats by gender are ${sum}. The 2 numbers must be equal.`,
    gender_split_partial:
      'This category has no seats by gender, but another category of the post has them. Type them for each category of the post.',
    seat_obc_form_mixed:
      'The post has seats of OBC and also of OBC-A or OBC-B. Save the seat matrix again to correct this.',
    seat_obc_form_mismatch:
      'The categories of the seat matrix are not the categories of the application form. Save the seat matrix again to correct this.',
    seat_obc_option_refused:
      'The application form has the options OBC-A and OBC-B, but the seat matrix has only OBC. Save the seat matrix again. If the error stays, the technical team must correct the application form.',
    unknown_key: 'The configuration has a key that the system does not know.',
    unknown_code: 'The code of an area is not in the master data.',
    legacy_layout_overflow: 'The text is too long for the page of the application PDF.',
    other: 'A part of the configuration is not valid.',
  },
  // A value that is not valid, for the fields with a rule of their own.
  invalidValues: {
    name: 'Enter the text with no space at the start or the end.',
    advertisementNo:
      'Use only the letters A to Z, digits, full stops, hyphens, underscores and slashes.',
    maxEdits: 'Enter a whole number from 1 to 10.',
    posts: 'The list must have 1 to 50 posts.',
    postCode: 'Enter a code with 1 to 32 letters, digits and underscores.',
    postTotal: 'Enter a whole number from 0 to 1000000.',
    amount: 'Enter an amount from 0 to 1000000 rupees.',
  },
  // The place and the last sentence of an error of the general list.
  errorPlaces: {
    config: (path: string) => `In the configuration, at ${path}: `,
    candidates: 'In the test candidates: ',
    openPoints: 'In the open points: ',
  },
  technicalPerson: 'A technical person must correct this.',
  seatPage: 'Correct it on the page of the seat matrix.',
  // The plain pages of the act routes.
  badRequest: 'The form is not valid. Open the page again.',
  noAccess: 'You do not have access to this page',
  notFound: 'Draft not found',
  notFoundTitle: 'Draft not found – WBPRB Admin Console',
  actionFailedTitle: 'The action cannot be done now',
  actionFailed: 'The action cannot be done now. Try again later.',
} as const;
