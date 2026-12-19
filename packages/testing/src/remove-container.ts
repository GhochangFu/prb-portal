// Removes a test container. Testcontainers stops the container and removes it immediately. Docker
// can then still report it as running and refuse the removal with HTTP 409, so a test file fails
// after all its tests passed. Only this error gets a new try; each other error goes to the caller.
const LIMIT_MS = 10_000;
const PAUSE_MS = 100;

export interface RemovableContainer {
  stop(): Promise<unknown>;
}

function isStillRunning(error: unknown): boolean {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    error.statusCode === 409 &&
    error.message.includes('container is running')
  );
}

export async function removeContainer(container: RemovableContainer): Promise<void> {
  const deadline = Date.now() + LIMIT_MS;
  for (;;) {
    try {
      await container.stop();
      return;
    } catch (error) {
      if (!isStillRunning(error) || Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}
