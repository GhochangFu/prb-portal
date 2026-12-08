// The Origin rule of the API and of the OTP service (owner answer Q14, owner review 2 I2; 1 copy,
// item gate run 4 G6). A request with a method that changes data needs the header Origin equal to
// the origin of the portal: a page of another site cannot send it from the browsers of its
// visitors.

// The methods that change no data.
export const SAFE_METHODS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS']);

// True for a method that changes no data.
export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
}

// True for a method that changes no data, or for the Origin of the portal.
export function originAllowed(
  method: string,
  origin: string | undefined,
  portalOrigin: string,
): boolean {
  return isSafeMethod(method) || origin === portalOrigin;
}
