// Removes secrets from an output line (design §16): the password of MIGRATION_DATABASE_URL (raw
// and URL-decoded) and each postgres:// URL. As packages/db/src/run-cli.ts does.

function urlPassword(value: string | undefined): string[] {
  if (value === undefined || !URL.canParse(value)) {
    return [];
  }
  const { password } = new URL(value);
  if (password === '') {
    return [];
  }
  try {
    return [password, decodeURIComponent(password)];
  } catch {
    // A bare % is not an escape: keep the raw password.
    return [password];
  }
}

/** The secret texts of the environment that no output line may hold. */
export function collectSecrets(env: NodeJS.ProcessEnv): string[] {
  return urlPassword(env.MIGRATION_DATABASE_URL);
}

/**
 * The line without the secrets and without a postgres:// URL. A URL ends at white space or at a
 * double quote, so a JSON text stays JSON.
 */
export function redact(text: string, secrets: readonly string[]): string {
  let result = text;
  for (const secret of secrets) {
    result = result.split(secret).join('***');
  }
  return result.replace(/postgres(?:ql)?:\/\/[^\s"]+/g, 'postgres://***');
}
