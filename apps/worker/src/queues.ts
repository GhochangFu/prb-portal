// The names of the BullMQ queues. Later items add their queues here.
export const QUEUES = { system: 'system' } as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];
