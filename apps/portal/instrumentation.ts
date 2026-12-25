// Next.js calls `register` 1 time when the server starts, before the first request.
export async function register(): Promise<void> {
  // The check ends the process, and only the runtime of Node.js can do that.
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { checkStart } = await import('./lib/start-check');
    checkStart();
  }
}
