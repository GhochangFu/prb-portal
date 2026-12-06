// Helpers for tests that wait for a rejection.
export async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  throw new Error('the call did not reject');
}

// The SQLSTATE of a rejected query. The test fails if the promise resolves.
export async function sqlState(promise: Promise<unknown>): Promise<unknown> {
  const error = await rejection(promise);
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;
}
