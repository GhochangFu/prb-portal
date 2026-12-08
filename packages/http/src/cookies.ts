// The cookies of the API and of the OTP service. Each cookie is HttpOnly, Secure and
// SameSite=Strict, for the whole site.

// The characters of a cookie name (a token) and of a cookie value (cookie-octet), RFC 6265 4.1.1.
// A value with a space, a quote, a comma, a semicolon or a backslash could add an attribute.
const NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const VALUE_PATTERN = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

// The value of the first cookie with the name in a Cookie header, or undefined.
export function cookieValue(header: string | undefined, name: string): string | undefined {
  if (header === undefined) return undefined;
  for (const part of header.split(';')) {
    const pair = part.trim();
    const equals = pair.indexOf('=');
    if (equals > 0 && pair.slice(0, equals) === name) return pair.slice(equals + 1);
  }
  return undefined;
}

// '<name>=<value>; Path=/; HttpOnly; Secure; SameSite=Strict', and '; Max-Age=<n>' when given.
// Throws Error('invalid_cookie') for a bad name, value or age. The message has no value.
export function cookieText(
  name: string,
  value: string,
  options: { maxAgeSeconds?: number } = {},
): string {
  const age = options.maxAgeSeconds;
  if (
    !NAME_PATTERN.test(name) ||
    !VALUE_PATTERN.test(value) ||
    (age !== undefined && (!Number.isSafeInteger(age) || age < 0))
  ) {
    throw new Error('invalid_cookie');
  }
  const text = `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict`;
  return age === undefined ? text : `${text}; Max-Age=${String(age)}`;
}
