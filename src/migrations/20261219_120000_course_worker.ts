import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>): Promise<void> {
  const columns = await db.run(sql`PRAGMA table_info(course_settings)`)
  for (const field of ['drain', 'notifications', 'reminders', 'retention']) {
    const column = 'worker_' + field + '_at'
    if (!columns.rows.some((row) => row.name === column)) {
      await db.run(sql.raw('ALTER TABLE course_settings ADD COLUMN ' + column + ' text'))
    }
  }
}

export function down(): Promise<void> {
  // Retain completed run markers so a rollback does not replay scheduled work.
  return Promise.resolve()
}
