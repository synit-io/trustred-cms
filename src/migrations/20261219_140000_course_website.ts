import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>) {
  const columns = await db.run(sql`PRAGMA table_info(events)`)
  if (!columns.rows.some((column) => column.name === 'course_id')) {
    await db.run(
      sql`ALTER TABLE events ADD COLUMN course_id numeric REFERENCES courses(id) ON DELETE RESTRICT`,
    )
  }
  await db.run(sql`CREATE INDEX IF NOT EXISTS events_course_id_idx ON events(course_id)`)

  for (const parent of ['pages', '_pages_v']) {
    const table = parent + '_blocks_courses'
    const versioned = parent === '_pages_v'
    await db.run(
      sql.raw(`CREATE TABLE IF NOT EXISTS ${table} (
      _order integer NOT NULL,
      _parent_id integer NOT NULL REFERENCES ${parent}(id) ON DELETE CASCADE,
      _path text NOT NULL,
      id ${versioned ? 'integer' : 'text'} PRIMARY KEY NOT NULL,
      headline text DEFAULT 'Nächste Kurse',
      intro text,
      "limit" numeric DEFAULT 3,
      selection text DEFAULT 'upcoming',
      course_ids text,
      show_availability integer DEFAULT true,
      show_catalogue_link integer DEFAULT true,
      ${versioned ? '_uuid text,' : ''}
      block_name text
    )`),
    )
    for (const field of ['order', 'parent_id', 'path']) {
      await db.run(
        sql.raw(`CREATE INDEX IF NOT EXISTS ${table}_${field}_idx ON ${table}(_${field})`),
      )
    }
  }
}

export function down() {
  throw new Error('Restore the pre-migration backup to roll back course website content.')
}
