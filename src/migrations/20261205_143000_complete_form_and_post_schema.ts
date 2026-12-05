import { sql, type MigrateUpArgs } from '@payloadcms/db-sqlite'

export async function up({ db }: Pick<MigrateUpArgs, 'db'>): Promise<void> {
  const formColumns = await db.run(sql`PRAGMA table_info(forms)`)
  if (!formColumns.rows.some((column) => column.name === 'preset_key')) {
    await db.run(sql`ALTER TABLE forms ADD COLUMN preset_key text`)
  }

  const postVersionColumns = await db.run(sql`PRAGMA table_info(_posts_v)`)
  if (!postVersionColumns.rows.some((column) => column.name === 'version_demo_seed_id')) {
    await db.run(sql`ALTER TABLE _posts_v ADD COLUMN version_demo_seed_id text`)
  }

  await db.run(sql`CREATE UNIQUE INDEX IF NOT EXISTS forms_preset_key_idx ON forms (preset_key)`)
  await db.run(sql`CREATE INDEX IF NOT EXISTS _posts_v_version_version_demo_seed_id_idx
    ON _posts_v (version_demo_seed_id)`)
}

export function down(): Promise<void> {
  // Older releases can use the schema with these fields present. Keep any stored values.
  return Promise.resolve()
}
