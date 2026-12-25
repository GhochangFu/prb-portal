// R1-104: the check of the settings before the portal answers a request.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from '../instrumentation.js';
import { checkStart } from '../lib/start-check.js';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function spies() {
  return {
    exit: vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never),
    write: vi.spyOn(process.stderr, 'write').mockImplementation(() => true),
  };
}

describe('the start check', () => {
  it('TC-R1-104-18 a wrong setting ends the process with the reason', () => {
    const { exit, write } = spies();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PORTAL_SHOW_DRAFTS', '1');
    checkStart();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      'portal: the server does not start: PORTAL_SHOW_DRAFTS must be 0 or not set in production\n',
    );
  });

  it('TC-R1-104-51 a wrong time of the texts ends the process with the reason', () => {
    const { exit, write } = spies();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('SESSION_IDLE_SECONDS', '299');
    checkStart();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
    expect(write).toHaveBeenCalledExactlyOnceWith(
      'portal: the server does not start: SESSION_IDLE_SECONDS must be a whole number from 300 to 7200\n',
    );
  });

  it('TC-R1-104-18 the server starts with a correct setting', async () => {
    const { exit, write } = spies();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('PORTAL_SHOW_DRAFTS', '0');
    checkStart();
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    await register();
    // Only the server of Node.js has the check.
    vi.stubEnv('PORTAL_SHOW_DRAFTS', '1');
    vi.stubEnv('NEXT_RUNTIME', 'edge');
    await register();
    expect(exit).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    await register();
    expect(exit).toHaveBeenCalledExactlyOnceWith(1);
  });
});
