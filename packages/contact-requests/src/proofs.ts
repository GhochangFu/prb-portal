// The kinds of proof that a staff member can select for a contact request (R1-105, owner answer Q1
// of 2026-12-23). This is the only list: the API and the console read it, so a change of the Board
// is a change of 1 line here. No server code in this file: the browser code of the console uses it.
export interface Proof {
  kind: string;
  label: string; // the word on the console pages
  idNumber: boolean; // true: only the last 4 characters of the number, never the full number
}

export const PROOFS = [
  { kind: 'madhyamik_admit', label: 'Madhyamik admit card', idNumber: false },
  { kind: 'aadhaar', label: 'Aadhaar card', idNumber: true },
  { kind: 'voter_id', label: 'Voter ID card', idNumber: true },
  { kind: 'pan', label: 'PAN card', idNumber: true },
  { kind: 'driving_licence', label: 'Driving licence', idNumber: true },
  { kind: 'passport', label: 'Passport', idNumber: true },
] as const satisfies readonly Proof[];

export type ProofKind = (typeof PROOFS)[number]['kind'];
export const PROOF_KINDS: readonly ProofKind[] = PROOFS.map((proof) => proof.kind);

const LAST_FOUR = /^[A-Za-z0-9]{4}$/;

export function proofOf(kind: string): Proof | undefined {
  return PROOFS.find((proof) => proof.kind === kind);
}

// false for an ID document when the reference is not exactly 4 letters or digits: a full ID number
// is never saved.
export function referenceAllowed(kind: string, reference: string): boolean {
  return proofOf(kind)?.idNumber !== true || LAST_FOUR.test(reference);
}
