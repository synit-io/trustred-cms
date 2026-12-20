// @vitest-environment node
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createClient } from '@libsql/client'
import { getPayload, createLocalReq } from 'payload'
import { it, expect, vi } from 'vitest'

import { maintainDemo } from '@/lib/trustred/courses/demo-reset'
import { demoFile, nextDemoHour } from '@/lib/trustred/courses/demo'
import { submitRegistration } from '@/lib/trustred/courses/registration'
import { getPublicCourse } from '@/lib/trustred/courses/public'

it('seeds only a fresh local demo, simulates checkout and resets only its own courses once per UTC slot', async () => {
  const root = await mkdtemp(join(tmpdir(), 'course-demo-'))
  const url = 'file:' + join(root, demoFile)
  try {
    vi.stubEnv('DATABASE_URL', url)
    vi.stubEnv('DEMO_MODE', 'true')
    vi.stubEnv('DEMO_MODE_RESET_CRON', '0 3 * * *')
    const run = (...args: string[]) =>
      promisify(execFile)(process.execPath, ['--import=tsx/esm', ...args], {
        env: { ...process.env, NODE_ENV: 'test' },
      })
    await run('scripts/run-migrations.ts')
    await expect(maintainDemo('reset')).rejects.toThrow('Unmarked')
    await run('scripts/course-demo.ts', 'seed')
    expect(await maintainDemo('seed')).toBe(false)
    await maintainDemo('add')
    const db = createClient({ url })
    const payload = await getPayload({ config: (await import('@/payload.config')).default })
    try {
      expect((await db.execute('SELECT id FROM courses')).rows).toHaveLength(4)
      const course = (
        await db.execute("SELECT id,slug FROM courses WHERE pricing_type='paid' LIMIT 1")
      ).rows[0]
      const publicCourse = await getPublicCourse(payload, String(course.slug))
      const quote = { amountCents: 2500, currency: 'EUR' }
      expect(publicCourse?.price).toEqual(quote)
      const fields = {
        firstName: 'Erika',
        lastName: 'Test',
        email: 'demo@example.test',
        street: 'Testweg',
        houseNumber: '1',
        postalCode: '10115',
        city: 'Musterstadt',
        consentAccepted: true,
      }
      await expect(
        submitRegistration(await createLocalReq({}, payload), Number(course.id), fields, {
          ...quote,
          amountCents: 2000,
        }),
      ).rejects.toMatchObject({ status: 409 })
      await submitRegistration(await createLocalReq({}, payload), Number(course.id), fields, quote)
      expect(
        (
          await db.execute(
            "SELECT payment_provider,status FROM course_registrations WHERE email='demo@example.test'",
          )
        ).rows,
      ).toEqual([{ payment_provider: 'demo', status: 'pending_review' }])
      expect((await db.execute('SELECT id FROM course_payments')).rows).toHaveLength(0)
      expect((await db.execute('SELECT id FROM course_email_outbox')).rows).toHaveLength(0)
      await db.execute("INSERT INTO faqs(question,answer) VALUES ('Keep','Protected')")
      expect(await maintainDemo('scheduled', new Date('2099-01-02T03:01:00Z'))).toBe(true)
      expect(await maintainDemo('scheduled', new Date('2099-01-03T02:59:00Z'))).toBe(false)
      expect((await db.execute('SELECT id FROM courses')).rows).toHaveLength(2)
      expect((await db.execute('SELECT question FROM faqs')).rows).toEqual([{ question: 'Keep' }])
      vi.stubEnv('DEMO_MODE_RESET_CRON', undefined)
      expect(await maintainDemo('scheduled', new Date('2099-01-03T03:00:00Z'))).toBe(true)
      expect(await maintainDemo('scheduled', new Date('2099-01-03T03:59:59Z'))).toBe(false)
      expect(await maintainDemo('scheduled', new Date('2099-01-03T04:00:00Z'))).toBe(true)
      expect(await maintainDemo('reset')).toBe(true)
      await db.execute("UPDATE courses SET source_id='legacy',legacy_id=slug")
      await expect(maintainDemo('reset')).rejects.toThrow('Imported')
      vi.stubEnv('NODE_ENV', 'production')
      await expect(maintainDemo('reset')).rejects.toThrow('dedicated')
      vi.stubEnv('TRUSTRED_DISPOSABLE_DEMO', 'true')
      await expect(maintainDemo('seed')).rejects.toThrow('dedicated')
      await expect(maintainDemo('reset')).rejects.toThrow('Restart')
      vi.stubEnv('TRUSTRED_DISPOSABLE_DEMO', undefined)
      vi.stubEnv('NODE_ENV', 'test')
      vi.stubEnv('DEMO_MODE', 'false')
      await expect(maintainDemo('reset')).rejects.toThrow('dedicated')
      vi.stubEnv('DEMO_MODE', 'true')
      vi.stubEnv('DATABASE_URL', 'file:' + join(root, 'production.sqlite'))
      await expect(maintainDemo('reset')).rejects.toThrow('dedicated')
      expect((await db.execute('SELECT id FROM courses')).rows).toHaveLength(2)
    } finally {
      db.close()
      await payload.destroy()
    }
  } finally {
    vi.unstubAllEnvs()
    await rm(root, { recursive: true, force: true })
  }
}, 60000)

it('schedules a new disposable site on the next full hour, including midnight', () => {
  const hour = Date.parse('2026-03-29T00:00:00Z')
  expect(nextDemoHour(hour - 1)).toBe(hour)
  expect(nextDemoHour(hour)).toBe(hour + 3600000)
})
