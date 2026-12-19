import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>): Promise<void> {
  await db.run(sql`CREATE TABLE IF NOT EXISTS course_rate_limits (
    id integer PRIMARY KEY NOT NULL,
    bucket text NOT NULL,
    attempts numeric NOT NULL,
    expires_at numeric NOT NULL
  )`)
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS course_rate_limits_bucket_idx ON course_rate_limits (bucket)`,
  )
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS course_rate_limits_expires_at_idx ON course_rate_limits (expires_at)`,
  )
}

export function down(): Promise<void> {
  // Preserve active limits across rollbacks.
  return Promise.resolve()
}
