import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

// Existing records may predate provider binding. Leave missing evidence null so
// recovery can flag ambiguous payments instead of guessing an identity or host.
export async function up({ db }: Pick<MigrateUpArgs, 'db'>) {
  const additions = {
    course_settings: ['worker_payments_at text'],
    course_registrations: ['reserved_registration_id text'],
    course_payments: [
      'pending_id text',
      'payment_environment text',
      'capture_request_id text',
      'last_lookup_at text',
      'observation text',
      'reviewed_by_id integer REFERENCES users(id) ON DELETE SET NULL',
      'legacy_reviewer_id text',
      'resolution text',
      'resolved_at text',
    ],
  }
  for (const [table, columns] of Object.entries(additions)) {
    const existing = await db.run(sql.raw('PRAGMA table_info(' + table + ')'))
    for (const definition of columns) {
      if (!existing.rows.some((row) => row.name === definition.split(' ')[0])) {
        await db.run(sql.raw('ALTER TABLE ' + table + ' ADD COLUMN ' + definition))
      }
    }
  }
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS course_payments_pending_id_idx ON course_payments(pending_id)`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS course_payments_capture_request_id_idx ON course_payments(capture_request_id)`,
  )
  await db.run(
    sql`CREATE UNIQUE INDEX IF NOT EXISTS course_registrations_reserved_registration_id_idx ON course_registrations(reserved_registration_id)`,
  )
}

export function down() {
  // Retain provider identities and review evidence across application rollbacks.
  return Promise.resolve()
}
