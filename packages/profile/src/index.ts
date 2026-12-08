// The candidate profile (R1-12): the field rules, the Aadhaar check and the Aadhaar encryption.
export * from './rules/index.js';
// The key ring and the encryption. The function that gives a key of the ring (ringKey) is not
// exported: only the code of this package can get a key.
export {
  AADHAAR_KEY_BYTES,
  AADHAAR_KEY_ID_PATTERN,
  AadhaarKeyRing,
  createAadhaarKeyRing,
  loadAadhaarKeyRing,
} from './aadhaar/key-ring.js';
export {
  AADHAAR_CIPHERTEXT_BYTES,
  AadhaarCryptoError,
  decryptAadhaar,
  encryptAadhaar,
} from './aadhaar/crypto.js';
export type { AadhaarCipherText, AadhaarCryptoErrorCode } from './aadhaar/crypto.js';
