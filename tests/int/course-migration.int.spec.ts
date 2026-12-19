// @vitest-environment node
import { createClient } from '@libsql/client'
import { execFile } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { expect, it } from 'vitest'

it('upgrades untracked SQLite databases without repeating the baseline or losing data', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'trustred-course-upgrade-'))
  const url = 'file:' + join(dir, 'upgrade.sqlite')
  const migrate = () =>
    promisify(execFile)(process.execPath, ['--import=tsx/esm', 'scripts/run-migrations.ts'], {
      env: { ...process.env, DATABASE_URL: url, NODE_ENV: 'test' },
    })
  try {
    await migrate()
    const client = createClient({ url })
    try {
      const tables = await client.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'course%'",
      )
      expect(tables.rows.length).toBe(11)
      expect(tables.rows.map(({ name }) => name)).toContain('course_rate_limits')
      expect((await client.execute('SELECT * FROM course_settings')).rows).toHaveLength(0)
      await client.execute("INSERT INTO faqs (question, answer) VALUES ('Existing', 'Preserve')")
      // Reproduce an installation without either migration tracking or course tables.
      await client.execute('DROP TABLE payload_migrations')
      for (const { name } of tables.rows.reverse()) await client.execute(`DROP TABLE "${name}"`)
      await migrate()
      await migrate()
      expect((await client.execute('SELECT question, answer FROM faqs')).rows).toEqual([
        { question: 'Existing', answer: 'Preserve' },
      ])
      expect((await client.execute('PRAGMA foreign_key_check')).rows).toHaveLength(0)
      expect(
        (
          await client.execute(
            "SELECT name FROM payload_migrations WHERE name LIKE '%add_course_foundation'",
          )
        ).rows,
      ).toHaveLength(1)
      for (const [table, columns] of Object.entries({
        events: ['course_id'],
        pages_blocks_courses: ['course_ids', 'selection', 'show_catalogue_link'],
        _pages_v_blocks_courses: ['course_ids', '_uuid'],
        course_payments: [
          'pending_id',
          'capture_request_id',
          'payment_environment',
          'observation',
          'last_lookup_at',
          'resolved_at',
          'resolution',
          'reviewed_by_id',
          'legacy_reviewer_id',
        ],
        course_registrations: ['reserved_registration_id'],
        course_settings: ['worker_payments_at'],
      })) {
        const { rows } = await client.execute('PRAGMA table_info(' + table + ')')
        expect(rows.map((row) => row.name)).toEqual(expect.arrayContaining(columns))
      }
      expect((await client.execute('PRAGMA foreign_key_list(events)')).rows).toContainEqual(
        expect.objectContaining({ from: 'course_id', table: 'courses', on_delete: 'RESTRICT' }),
      )
      await client.execute('INSERT INTO course_settings DEFAULT VALUES')
      expect((await client.execute('SELECT mode FROM course_settings')).rows).toEqual([
        { mode: 'disabled' },
      ])
      await client.execute(
        "INSERT INTO courses (title, slug, description, location, starts_at, ends_at, capacity) VALUES ('A','a','A','A','2030-01-01','2030-01-02',1)",
      )
      const definition = await client.execute("SELECT sql FROM sqlite_master WHERE name='courses'")
      expect(definition.rows[0].sql).toContain('AUTOINCREMENT')
      const reserve = "INSERT INTO course_reservations (course_id, fingerprint) VALUES (1,'claim')"
      await client.execute(reserve)
      await expect(client.execute(reserve)).rejects.toThrow(/unique/i)
    } finally {
      client.close()
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 60_000)
