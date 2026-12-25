// The public PDF of each drive (R1-131), for the prb_app login: it can read only these columns.
import { sql } from 'kysely';
import type { QueryExecutorProvider } from 'kysely';

export interface PublicPdf {
  driveCode: string;
  objectKey: string;
  sizeBytes: number;
  /** The time of the approval. */
  publishedAt: Date;
}

export async function listPublicPdfs(db: QueryExecutorProvider): Promise<PublicPdf[]> {
  const { rows } = await sql<{
    drive_code: string;
    object_key: string;
    size_bytes: number;
    approved_at: Date;
  }>`select drive_code, object_key, size_bytes, approved_at from drive_official_pdf
    where state = 'public' order by drive_code`.execute(db);
  return rows.map((row) => ({
    driveCode: row.drive_code,
    objectKey: row.object_key,
    sizeBytes: row.size_bytes,
    publishedAt: row.approved_at,
  }));
}
