// The store of the documents of a submitted application in the API (R1-17): a read of the table
// application_document of a drive database. The worker writes the rows (@prb/documents). Each
// query is a Kysely builder call with parameters.
import type { DriveDb } from './drive-connections.provider.js';

export interface DocumentRow {
  id: string;
  objectKey: string;
}

/** The newest application_pdf row of an application (the highest id), or undefined. */
export async function readLatestDocument(
  db: DriveDb,
  applicationId: string,
): Promise<DocumentRow | undefined> {
  const row = await db
    .selectFrom('application_document')
    .select(['id', 'object_key'])
    .where('application_id', '=', applicationId)
    .where('kind', '=', 'application_pdf')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return row === undefined ? undefined : { id: row.id, objectKey: row.object_key };
}
