import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeContainer } from './remove-container.js';

// The error of Docker in the CI run of #114: the stop is done, but Docker still reports the
// container as running.
function stillRunning(): Error {
  return Object.assign(
    new Error(
      '(HTTP code 409) unexpected - cannot remove container "90a5963c46bb": container is running: stop the container before removing or force remove ',
    ),
    { statusCode: 409 },
  );
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('removeContainer', () => {
  it('TC-R1-01-98 (a) tries again while Docker reports the container as running', async () => {
    const stop = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(stillRunning())
      .mockRejectedValueOnce(stillRunning())
      .mockResolvedValue(undefined);
    const done = expect(removeContainer({ stop })).resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    await done;
    expect(stop).toHaveBeenCalledTimes(3);
  });

  it('TC-R1-01-98 (b) gives the error after 10 s when the container does not stop', async () => {
    const stop = vi.fn<() => Promise<unknown>>().mockImplementation(() => {
      return Promise.reject(stillRunning());
    });
    const start = Date.now();
    const done = expect(removeContainer({ stop })).rejects.toThrow('container is running');
    await vi.runAllTimersAsync();
    await done;
    expect(stop.mock.calls.length).toBeGreaterThan(1);
    expect(Date.now() - start).toBeGreaterThanOrEqual(10_000);
    expect(Date.now() - start).toBeLessThan(11_000);
  });

  it.each([
    ['a different status', Object.assign(new Error('container is running'), { statusCode: 500 })],
    ['a different conflict', Object.assign(new Error('name in use'), { statusCode: 409 })],
    ['an error with no status', new Error('connect ENOENT /var/run/docker.sock')],
  ])('TC-R1-01-98 (c) gives %s at once', async (_name, error) => {
    const stop = vi.fn<() => Promise<unknown>>().mockRejectedValue(error);
    await expect(removeContainer({ stop })).rejects.toBe(error);
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
