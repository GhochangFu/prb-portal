// Removes a test container. Testcontainers stops the container and removes it immediately. Docker
// can then still report it as running and refuse the removal with HTTP 409, so a test file fails
// after all its tests passed. Only this error gets a new try; each other error goes to the caller.
// On a busy CI machine Docker can report it as running for more than 10 s. The container is only for
// 1 test file, so the helper then removes it by force.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const LIMIT_MS = 10_000;
const PAUSE_MS = 100;

const run = promisify(execFile);

export interface RemovableContainer {
  stop(): Promise<unknown>;
  getId(): string;
}

function isStillRunning(error: unknown): boolean {
  return (
    error instanceof Error &&
    'statusCode' in error &&
    error.statusCode === 409 &&
    error.message.includes('container is running')
  );
}

function removeByForce(id: string): Promise<unknown> {
  return run('docker', ['rm', '--force', '--volumes', id]);
}

export async function removeContainer(
  container: RemovableContainer,
  force: (id: string) => Promise<unknown> = removeByForce,
): Promise<void> {
  const deadline = Date.now() + LIMIT_MS;
  for (;;) {
    try {
      await container.stop();
      return;
    } catch (error) {
      if (!isStillRunning(error)) throw error;
      if (Date.now() >= deadline) {
        await force(container.getId());
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, PAUSE_MS));
    }
  }
}
