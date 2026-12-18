// The time to the end of a staff session (R1-52). The console reads it to show the warning before
// the idle end. The session ends at the earlier of 2 ends: lastSeenAt + the idle time and
// createdAt + the absolute time (the rule of the Lua script STAFF_SESSION_USE_LUA).
export interface SessionLife {
  expiresInSeconds: number;
  endsBy: 'idle' | 'absolute';
}

const MS = 1000;

// The earlier of the 2 ends, in whole seconds from now (rounded down, never below 0). When the 2
// ends are equal, endsBy is 'absolute'. createdAt and lastSeenAt are epoch ms, as in the record
// of the staff session store.
export function sessionLife(
  record: { createdAt: number; lastSeenAt: number },
  config: { sessionIdleSeconds: number; sessionAbsoluteSeconds: number },
  now: Date,
): SessionLife {
  const idleEnd = record.lastSeenAt + config.sessionIdleSeconds * MS;
  const absoluteEnd = record.createdAt + config.sessionAbsoluteSeconds * MS;
  const endsBy = absoluteEnd <= idleEnd ? 'absolute' : 'idle';
  const end = Math.min(idleEnd, absoluteEnd);
  return {
    expiresInSeconds: Math.max(0, Math.floor((end - now.getTime()) / MS)),
    endsBy,
  };
}
