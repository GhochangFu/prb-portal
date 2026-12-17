// The metric counters of the login (R1-46): the wrong tries, the new delays and locks, and the
// refused requests; and the logins of a trusted device that passed an account lock (R1-70). The
// only attribute keys are group, step and scope. No attribute has a login text, an IP address or
// an account ID.
import type { Telemetry } from '@prb/telemetry';

export type LoginGroup = 'candidate' | 'staff';

export interface LoginMetrics {
  failure(step: 'password' | 'second_factor'): void; // prb.login.failures { group, step }
  lock(scope: 'account' | 'account_ip'): void; // prb.login.locks { group, scope }
  refused(): void; // prb.login.refused { group }
  trusted(): void; // prb.login.trusted { group }
}

// telemetry undefined: each function does nothing. The 4 counters are made 1 time.
export function createLoginMetrics(
  telemetry: Telemetry | undefined,
  group: LoginGroup,
): LoginMetrics {
  if (telemetry === undefined) {
    return {
      failure() {
        // No telemetry: no count.
      },
      lock() {
        // No telemetry: no count.
      },
      refused() {
        // No telemetry: no count.
      },
      trusted() {
        // No telemetry: no count.
      },
    };
  }
  const failures = telemetry.meter.createCounter('prb.login.failures');
  const locks = telemetry.meter.createCounter('prb.login.locks');
  const refused = telemetry.meter.createCounter('prb.login.refused');
  const trusted = telemetry.meter.createCounter('prb.login.trusted');
  return {
    failure(step) {
      failures.add(1, { group, step });
    },
    lock(scope) {
      locks.add(1, { group, scope });
    },
    refused() {
      refused.add(1, { group });
    },
    trusted() {
      trusted.add(1, { group });
    },
  };
}
