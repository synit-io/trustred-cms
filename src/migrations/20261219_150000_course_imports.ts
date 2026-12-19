import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

// One frozen export is one atomic batch. Keep evidence independent of account deletion.
export async function up({ db }: Pick<MigrateUpArgs, 'db'>) {
  await db.run(sql`CREATE TABLE IF NOT EXISTS trustred_course_imports (
    source_id text PRIMARY KEY NOT NULL,
    manifest_hash text NOT NULL,
    plan_hash text NOT NULL,
    target_hash text NOT NULL,
    staff_map text NOT NULL,
    imported_at text NOT NULL
  )`)
}

export function down() {
  throw new Error('Restore the pre-import backup to undo an import.')
}
