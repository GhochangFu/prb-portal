// Settings of the tool and of the drive connections. A bad setting names the variable but never
// shows a value, because a value can hold a password (design §16).
import { ConfigError } from '@prb/config';
import { z } from 'zod';

// The one check for every PostgreSQL URL setting (MIGRATION, CENTRAL and BOOTSTRAP).
export const postgresUrl = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (url.protocol === 'postgres:' || url.protocol === 'postgresql:') && url.hostname !== '';
});

export function parseSettings<S extends z.ZodType>(schema: S, env: NodeJS.ProcessEnv): z.output<S> {
  const result = schema.safeParse(env);
  if (!result.success) {
    // Only the paths of the issues: an issue can hold the received value.
    const variables = [...new Set(result.error.issues.map((issue) => String(issue.path[0])))];
    throw new ConfigError(variables);
  }
  return result.data;
}

const migrationSchema = z.object({ MIGRATION_DATABASE_URL: postgresUrl });

export interface MigrationConfig {
  migrationDatabaseUrl: string;
}

export function loadMigrationConfig(env: NodeJS.ProcessEnv): MigrationConfig {
  const s = parseSettings(migrationSchema, env);
  return { migrationDatabaseUrl: s.MIGRATION_DATABASE_URL };
}

const drivePoolSchema = z.object({
  CENTRAL_DATABASE_URL: postgresUrl,
  // A whole number from 1 to 50. The default is 5.
  DRIVE_POOL_MAX: z
    .string()
    .regex(/^[0-9]{1,2}$/)
    .refine((value) => Number(value) >= 1 && Number(value) <= 50)
    .optional(),
});

export interface DriveConnectionsConfig {
  centralDatabaseUrl: string;
  drivePoolMax: number;
}

export function loadDriveConnectionsConfig(env: NodeJS.ProcessEnv): DriveConnectionsConfig {
  const s = parseSettings(drivePoolSchema, env);
  return {
    centralDatabaseUrl: s.CENTRAL_DATABASE_URL,
    drivePoolMax: s.DRIVE_POOL_MAX === undefined ? 5 : Number(s.DRIVE_POOL_MAX),
  };
}
