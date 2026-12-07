// One statement in its own transaction, rolled back: the outcome is the SQLSTATE and the message.
import type pg from 'pg';

export type Run = (client: pg.Client) => Promise<pg.QueryResult>;

export interface Outcome {
  code: unknown;
  message: unknown;
  constraint?: unknown; // the constraint or column that PostgreSQL names in the error
}

export function codeOf(error: unknown): unknown {
  return typeof error === 'object' && error !== null && 'code' in error ? error.code : '?';
}

// Runs the setup and the statement in one transaction, then rolls back. `code` is 'none' when the
// statement gives no error. A failure of the setup is not an outcome: it fails the test.
export async function attempt(
  client: pg.Client,
  run: Run,
  setup: readonly Run[] = [],
): Promise<Outcome> {
  await client.query('begin');
  try {
    for (const step of setup) await step(client);
    try {
      await run(client);
      return { code: 'none', message: undefined };
    } catch (error) {
      const fields = typeof error === 'object' && error !== null ? error : {};
      return {
        code: codeOf(error),
        message: error instanceof Error ? error.message : undefined,
        constraint:
          'constraint' in fields && fields.constraint !== undefined
            ? fields.constraint
            : 'column' in fields
              ? fields.column
              : undefined,
      };
    }
  } finally {
    await client.query('rollback');
  }
}
