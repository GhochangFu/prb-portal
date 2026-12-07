// The names of the BullMQ queues. Later items add their queues here. The link job has its own
// queue: a long chain check or daily copy of the queue `audit` must not stop the link.
export const QUEUES = { system: 'system', audit: 'audit', auditLink: 'audit-link' } as const;

// The audit jobs: audit-link on the queue `audit-link`, the other 2 on the queue `audit`. Each
// name is also the ID of its job scheduler.
export const AUDIT_JOBS = {
  link: 'audit-link',
  chainCheck: 'audit-chain-check',
  dailyCopy: 'audit-daily-copy',
} as const;
