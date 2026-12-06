// SQL helpers of the tests. A name goes into SQL only through sql.id() (design §16).
import { sql, type Kysely } from 'kysely';

export async function dropDatabase(db: Kysely<unknown>, name: string): Promise<void> {
  await sql`drop database ${sql.id(name)} with (force)`.execute(db);
}
