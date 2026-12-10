// The stop of a service entry (planner decision P9, review of PR #45). The handlers are set before
// the start ends: a SIGTERM or SIGINT during the start waits for the service, then closes it. A
// failed start or a failed close does not stop the flush of the last spans (5 s at most). The
// process then ends with exit code 0.
export interface Closable {
  close(): Promise<unknown>;
}

export interface StopDeps {
  once(signal: NodeJS.Signals, listener: () => void): void;
  exit(code: number): void;
}

const PROCESS_DEPS: StopDeps = {
  once: (signal, listener) => {
    process.once(signal, listener);
  },
  exit: (code) => process.exit(code),
};

export function stopOnSignals(
  started: Promise<Closable>,
  telemetry: { shutdown(): Promise<void> },
  deps: StopDeps = PROCESS_DEPS,
): void {
  const stop = (): void => {
    void started
      .then((service) => service.close())
      .catch(() => undefined)
      .then(() => telemetry.shutdown())
      .then(() => {
        deps.exit(0);
      });
  };
  deps.once('SIGTERM', stop);
  deps.once('SIGINT', stop);
}
