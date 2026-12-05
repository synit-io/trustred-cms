import { MigrateDownArgs, MigrateUpArgs, sql } from '@payloadcms/db-sqlite'

type ColumnRow = { name?: unknown }

const markerTables = ['crew', 'equipment', 'events', 'faqs', 'media', 'operations', 'posts']

async function hasColumn(db: MigrateUpArgs['db'], table: string, column: string) {
  const columns = await db.run(sql.raw(`PRAGMA table_info('${table}');`))
  return columns.rows.some((row) => String((row as ColumnRow).name) === column)
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  for (const table of markerTables) {
    if (!(await hasColumn(db, table, 'demo_seed_id'))) {
      await db.run(sql.raw(`ALTER TABLE \`${table}\` ADD \`demo_seed_id\` text;`))
    }

    await db.run(
      sql.raw(
        `CREATE INDEX IF NOT EXISTS \`${table}_demo_seed_id_idx\` ON \`${table}\` (\`demo_seed_id\`);`,
      ),
    )
  }
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  for (const table of markerTables) {
    await db.run(sql.raw(`DROP INDEX IF EXISTS \`${table}_demo_seed_id_idx\`;`))

    if (await hasColumn(db, table, 'demo_seed_id')) {
      await db.run(sql.raw(`ALTER TABLE \`${table}\` DROP COLUMN \`demo_seed_id\`;`))
    }
  }
}
