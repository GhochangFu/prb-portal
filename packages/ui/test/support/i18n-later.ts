// The keys that later items add to en.json and bn.json. The hash tests of an earlier item leave
// them out (R1-60 plan, X1 and L9).

/** The new keys of R1-60 with their English text (plan Task 1), in the order of the files. */
export const R1_60_EN: Readonly<Record<string, string>> = {
  'upload.warning.recentPhoto':
    'Upload a recent passport-size photograph, taken in the last 3 months before the date of your application. The Board compares it with the photographs taken at each stage of the recruitment. If one does not match, your candidature can be rejected.',
  'upload.photo.title': 'Photograph',
  'upload.signature.title': 'Full signature in longhand',
  'upload.chip.jpeg': 'JPEG',
  'upload.chip.pdf': 'PDF',
  'upload.chip.cm': '{width} cm × {height} cm',
  'upload.rules.typesOr': '{a} or {b}',
  'upload.rules.line': '{types}, {size}',
  'upload.photo.ruleLine':
    'Face forward, eyes open, no head covering, no dark glasses, background in clear contrast.',
  'upload.replacePhoto': 'Replace photo',
  'upload.replaceSignature': 'Replace signature',
  'upload.rules.link': 'See the rules and samples',
  'upload.rules.title': 'Rules and samples',
  'upload.rules.tabPhoto': 'Photo',
  'upload.rules.tabSignature': 'Signature',
  'upload.photo.rulesTitle': 'Photo rules',
  'upload.photo.lead1':
    'Check how your uploaded photo must look. The pictures below are samples only.',
  'upload.photo.lead2': 'To prevent a rejection at any stage, your photo must obey these rules:',
  'upload.photo.rule1': 'A recent photo, facing forward and looking straight at the camera.',
  'upload.photo.rule2': 'Nothing covers the face.',
  'upload.photo.rule3': 'The background is in clear contrast to you.',
  'upload.photo.rule4': 'No head covering.',
  'upload.photo.rule5': 'Eyes open and visible, with no reflection or glare from glasses.',
  'upload.photo.rule6': 'No sunglasses, tinted glasses, glass frames or hair over the eyes.',
  'upload.photo.rule7': 'No "red eye".',
  'upload.photo.rule8': 'No shadows in the picture.',
  'upload.photo.rule9': 'A normal expression.',
  'upload.caution.lead': 'Caution:',
  'upload.photo.caution':
    'Check that your photo fits well inside the white box. If it does not, scan the photo again and upload it again. Keep the proportion: {pixels}, or {cm}.',
  'upload.signature.rulesTitle': 'Signature rules',
  'upload.signature.lead1': 'How to sign in longhand. The pictures below are samples only.',
  'upload.signature.lead2': 'Obey this rule when you upload the full signature in longhand:',
  'upload.signature.rule':
    'Sign your full name as you wrote it in "Applicant\'s name", in longhand.',
  'upload.signature.exampleA': "Example a) Applicant's name: ABC DEF. Signature: Abc Def",
  'upload.signature.exampleB': "Example b) Applicant's name: MD. ABC DEF. Signature: Md. Abc Def",
  'upload.signature.caution':
    'Check that your signature fits inside the white box. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size {size}; {pixels}, or {cm}.',
  'upload.signature.matchNote': 'Check that the signature matches the name in your application.',
  'upload.applicantName': 'Applicant name: {name}',
  'upload.declaration.photo':
    'I have seen how the photo must look, and I uploaded and cropped it accordingly.',
  'upload.declaration.signature':
    'I have seen how to sign, and I uploaded and cropped it accordingly.',
  'upload.declaration.hint': 'Open "See the rules and samples" first.',
  'upload.declaration.ticked': 'Ticked: {text}',
  'upload.declaration.openPhoto': 'Open the photo rules and samples, then tick the declaration.',
  'upload.declaration.openSignature':
    'Open the signature rules and samples, then tick the declaration.',
  'upload.declaration.tick': 'Tick the declaration: {title}',
  'upload.declaration.failed': 'We could not save your tick. Try again.',
  'upload.declaration.outdated':
    'The text of this declaration changed. Read it again, then tick it.',
  'upload.crop.rotateLeft': 'Rotate left',
  'upload.crop.rotateRight': 'Rotate right',
  'upload.crop.reset': 'Reset',
  'upload.crop.keysAll':
    'Use the arrow keys to move the picture, + and - to zoom, [ and ] to rotate, 0 to reset, and Enter to use it.',
  'upload.crop.helpPhoto':
    'Move and zoom the picture until your face fits inside the oval and the frame.',
  'upload.crop.helpSignature':
    'Move and zoom the picture until your whole signature fills the frame. Do not cut the tails or tops of letters.',
  'upload.crop.printPreview': 'Print size preview',
  'upload.crop.previewSmaller': 'Shown smaller than the print size',
  'upload.docs.caption': 'Documents',
  'upload.docs.colDocument': 'Document',
  'upload.docs.colNeeded': 'Needed because',
  'upload.docs.colRules': 'File rules',
  'upload.docs.colStatus': 'Status',
  'upload.docs.colAction': 'Action',
  'upload.docs.notNeeded': 'Not needed',
  'upload.docs.notUploaded': 'Not uploaded',
  'upload.docs.uploaded': 'Uploaded',
  'upload.docs.download': 'Download',
  'upload.docs.downloadFailed': 'We could not get the file. Try again.',
  'upload.needed.all': 'Needed for every applicant',
  'upload.needed.generic': 'Needed for some answers in this form',
  'upload.needed.is': '{field} is {value}',
  'upload.needed.isNot': '{field} is not {value}',
  'upload.needed.gte': '{field} is {value} or more',
  'upload.needed.gt': '{field} is more than {value}',
  'upload.needed.lte': '{field} is {value} or less',
  'upload.needed.lt': '{field} is less than {value}',
  'upload.needed.isSet': '{field} is answered',
  'upload.needed.listOr': '{list} or {last}',
  'upload.needed.and': '{a} and {b}',
  'upload.needed.or': '{a}, or {b}',
  'sample.photoCorrect.alt':
    'Sample of a correct photo: head and shoulders, face forward, plain light background.',
  'sample.photoMistakes.alt':
    'Samples of 4 wrong photos: with a cap, with dark glasses, with the face to the side, with a dark background.',
  'sample.signatureCorrect.alt': 'Sample of a correct signature: Abc Def in longhand.',
  'sample.signatureWrong.alt':
    'Samples of 2 wrong signatures: initials only, and a signature with the tails cut.',
  'sample.label.cap': 'Cap',
  'sample.label.darkGlasses': 'Dark glasses',
  'sample.label.sideFace': 'Side face',
  'sample.label.darkBackground': 'Dark background',
  'sample.label.initials': 'Initials only',
  'sample.label.tailsCut': 'Tails cut',
  'upload.card.required': ' (required)',
  'upload.crop.cautionPhoto':
    'Check that your photo fits well inside the frame. If it does not, scan the photo again and upload it again. Keep the proportion: {pixels}, or {cm}.',
  'upload.crop.cautionSignature':
    'Check that your signature fits inside the frame. The tails of letters such as y, g and p, and the tops of letters such as T, E, B and P, must not be cut. If they are cut, scan the signature again and upload it again. Size {size}; {pixels}, or {cm}.',
  'upload.size.kb': '{size} KB',
  'upload.size.mb': '{size} MB',
};

/** The new keys of R1-60. */
export const R1_60_KEYS: readonly string[] = Object.keys(R1_60_EN);

/** The new keys of R1-69 (zero-fee drives, lead decisions L4, L5). */
export const R1_69_KEYS: readonly string[] = [
  'frame.noFee',
  'drives.noFee',
  'drives.lastDateNoFee',
  'submitted.complete',
];

/** The new keys of R1-17 (plan "Fixed values": the PDF labels and the texts of the PDF link). */
export const R1_17_KEYS: readonly string[] = [
  'pdf.form.title',
  'pdf.form.advertisementNo',
  'pdf.form.submittedOn',
  'pdf.form.photo',
  'pdf.form.signature',
  'pdf.download',
  'pdf.note',
  'pdf.notReady',
  'pdf.unavailable',
  // TC-R1-17-64 (lead request of 2026-12-16): the PDF action of a card on My applications.
  'applications.action.download',
];

/** The new keys of R1-62 (plan Task 3): the overall badge of a drive card and the dashboard lead. */
export const R1_62_KEYS: readonly string[] = [
  'drives.badge.eligible',
  'drives.badge.not_eligible',
  'drives.badge.unknown',
  'drives.badge.profile_incomplete',
  'dashboard.lead',
  // Owner answer OQ3 (b) of 2026-12-17: the empty line of the minimal Admit cards page.
  'admitCards.empty',
];
