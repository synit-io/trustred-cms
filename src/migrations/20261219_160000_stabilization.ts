import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>) {
  for (const [table, column] of [
    ['course_settings', 'worker_runs'],
    ['course_registrations', 'disclosure_version'],
  ]) {
    const result = await db.run(sql`PRAGMA table_info(${sql.identifier(table)})`)
    if (!result.rows.some((row) => row.name === column))
      await db.run(
        sql`ALTER TABLE ${sql.identifier(table)} ADD COLUMN ${sql.identifier(column)} text`,
      )
  }
  await db.run(sql`CREATE TABLE IF NOT EXISTS form_deliveries(
 id integer PRIMARY KEY AUTOINCREMENT,submission integer NOT NULL,recipient text NOT NULL,message text,
 status text NOT NULL,attempt numeric DEFAULT 0 NOT NULL,due text,audit text,
 updated_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 created_at text NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')))`)
  await db.run(
    sql`CREATE INDEX IF NOT EXISTS form_deliveries_submission_idx ON form_deliveries(submission)`,
  )
  await db.run(sql`CREATE INDEX IF NOT EXISTS form_deliveries_due_idx ON form_deliveries(due)`)
}
export function down() {
  throw new Error('Restore the pre-upgrade backup to preserve notification history.')
}
