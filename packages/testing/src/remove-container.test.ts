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

const ID = '90a5963c46bb';
const containerOf = (stop: () => Promise<unknown>) => ({ stop, getId: () => ID });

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
    const force = vi.fn<(id: string) => Promise<unknown>>();
    const done = expect(removeContainer(containerOf(stop), force)).resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    await done;
    expect(stop).toHaveBeenCalledTimes(3);
    expect(force).not.toHaveBeenCalled();
  });

  // The CI run of #184: Docker reported the stopped container as running for more than 10 s.
  it('TC-R1-01-98 (b) removes the container by force when Docker reports it as running for 10 s', async () => {
    const stop = vi.fn<() => Promise<unknown>>().mockImplementation(() => {
      return Promise.reject(stillRunning());
    });
    const force = vi.fn<(id: string) => Promise<unknown>>().mockResolvedValue(undefined);
    const start = Date.now();
    const done = expect(removeContainer(containerOf(stop), force)).resolves.toBeUndefined();
    await vi.runAllTimersAsync();
    await done;
    expect(stop.mock.calls.length).toBeGreaterThan(1);
    expect(force.mock.calls).toEqual([[ID]]);
    expect(Date.now() - start).toBeGreaterThanOrEqual(10_000);
    expect(Date.now() - start).toBeLessThan(11_000);
  });

  it('TC-R1-01-98 (d) gives the error of the removal by force', async () => {
    const stop = vi.fn<() => Promise<unknown>>().mockImplementation(() => {
      return Promise.reject(stillRunning());
    });
    const error = new Error('no such container');
    const force = vi.fn<(id: string) => Promise<unknown>>().mockRejectedValue(error);
    const done = expect(removeContainer(containerOf(stop), force)).rejects.toBe(error);
    await vi.runAllTimersAsync();
    await done;
    expect(force).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a different status', Object.assign(new Error('container is running'), { statusCode: 500 })],
    ['a different conflict', Object.assign(new Error('name in use'), { statusCode: 409 })],
    ['an error with no status', new Error('connect ENOENT /var/run/docker.sock')],
  ])('TC-R1-01-98 (c) gives %s at once', async (_name, error) => {
    const stop = vi.fn<() => Promise<unknown>>().mockRejectedValue(error);
    const force = vi.fn<(id: string) => Promise<unknown>>();
    await expect(removeContainer(containerOf(stop), force)).rejects.toBe(error);
    expect(force).not.toHaveBeenCalled();
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
