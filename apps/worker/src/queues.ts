// The names of the BullMQ queues. Later items add their queues here.
export const QUEUES = { system: 'system', audit: 'audit' } as const;

// The jobs of the queue `audit`. Each name is also the ID of its job scheduler.
export const AUDIT_JOBS = {
  link: 'audit-link',
  chainCheck: 'audit-chain-check',
  dailyCopy: 'audit-daily-copy',
} as const;
