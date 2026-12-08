// The rules of the profile fields. The portal form and the API use the same rules. No file of this
// folder imports a Node module or a database module: the browser can load them.
export { checkAadhaar } from './aadhaar.js';
export type { AadhaarCheck } from './aadhaar.js';
