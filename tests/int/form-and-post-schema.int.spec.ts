// @vitest-environment node
import { createClient } from '@libsql/client'
import { sql } from '@payloadcms/db-sqlite'
import { drizzle } from '@payloadcms/db-sqlite/drizzle/libsql'
import { expect, it } from 'vitest'

import { down, up } from '@/migrations/20261205_143000_complete_form_and_post_schema'

it('preserves existing form and post data across migration, retry, and rollback', async () => {
  const client = createClient({ url: 'file::memory:' })
  const db = drizzle(client)

  try {
    await db.run(sql`CREATE TABLE forms (id integer PRIMARY KEY, title text NOT NULL)`)
    await db.run(sql`CREATE TABLE form_submissions (form_id integer REFERENCES forms (id))`)
    await db.run(sql`CREATE TABLE _posts_v (id integer PRIMARY KEY, version_title text NOT NULL)`)
    await db.run(sql`INSERT INTO forms VALUES (1, 'Existing form'), (2, 'Another form')`)
    await db.run(sql`INSERT INTO form_submissions VALUES (1)`)
    await db.run(sql`INSERT INTO _posts_v VALUES (1, 'Existing post version')`)

    await up({ db })

    expect((await db.run(sql`SELECT id, title, preset_key FROM forms ORDER BY id`)).rows).toEqual([
      { id: 1, title: 'Existing form', preset_key: null },
      { id: 2, title: 'Another form', preset_key: null },
    ])
    expect((await db.run(sql`SELECT form_id FROM form_submissions`)).rows).toEqual([{ form_id: 1 }])
    expect(
      (await db.run(sql`SELECT version_title, version_demo_seed_id FROM _posts_v`)).rows,
    ).toEqual([{ version_title: 'Existing post version', version_demo_seed_id: null }])

    await db.run(sql`UPDATE forms SET preset_key = 'contact' WHERE id = 1`)
    await db.run(sql`UPDATE _posts_v SET version_demo_seed_id = 'starter-demo-v1' WHERE id = 1`)
    await up({ db })
    await down()
    await up({ db })

    expect((await db.run(sql`SELECT preset_key FROM forms WHERE id = 1`)).rows).toEqual([
      { preset_key: 'contact' },
    ])
    expect(
      (await db.run(sql`SELECT version_demo_seed_id FROM _posts_v WHERE id = 1`)).rows,
    ).toEqual([{ version_demo_seed_id: 'starter-demo-v1' }])
    await expect(
      db.run(sql`UPDATE forms SET preset_key = 'contact' WHERE id = 2`),
    ).rejects.toThrow()
  } finally {
    client.close()
  }
})
