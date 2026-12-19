import 'dotenv/config'
import { DatabaseSync } from 'node:sqlite'
import { setTimeout as sleep } from 'node:timers/promises'
import { sql } from '@payloadcms/db-sqlite'
import { getPayload } from 'payload'

import { courseSchema } from './course-schema'
import config from '../src/payload.config'
import { runCourseCycle } from '../src/lib/trustred/courses/scheduler'

const stop = new AbortController()
process.once('SIGINT', () => stop.abort())
process.once('SIGTERM', () => stop.abort())

// Only one scheduler may run per SQLite file. Lock a separate, empty database
// so web writes stay available during SMTP and payment requests. The OS
// releases ownership even if a worker crashes before its finally block.
async function runExclusive(work: () => Promise<void>) {
  const url = process.env.DATABASE_URL || 'file:./data/trustred.sqlite'
  if (!url.startsWith('file:')) throw new Error('Local SQLite database required')
  const lock = new DatabaseSync(url.slice(5) + '.worker.sqlite')
  try {
    try {
      lock.exec('BEGIN IMMEDIATE')
    } catch (error) {
      if (error instanceof Error && 'errcode' in error && error.errcode === 5) {
        console.info('Another worker owns the current cycle. Skipping this run.')
        return
      }
      throw error
    }
    await work()
  } finally {
    lock.close()
  }
}

async function main() {
  const once = process.argv.includes('--once')
  const interval = 5 * 60_000
  // Only the web startup migration process may change the schema.
  process.env.PAYLOAD_MIGRATING = 'true'
  const payload = await getPayload({ config })
  try {
    const ready = await payload.db.drizzle.get(sql`SELECT id FROM payload_migrations
      WHERE name=${courseSchema} LIMIT 1`)
    if (!ready) throw new Error('Pending course migrations')
    while (!stop.signal.aborted) {
      try {
        await runExclusive(async () => {
          const ok = await runCourseCycle(payload, new Date(), () => stop.signal.aborted)
          if (!ok && once) process.exitCode = 1
        })
      } catch {
        payload.logger.error({ event: 'courses.worker_failed' }, 'Course worker cycle failed')
        if (once) process.exitCode = 1
      }
      if (once || stop.signal.aborted) break
      await sleep(interval - (Date.now() % interval), undefined, { signal: stop.signal }).catch(
        (error) => {
          if (!stop.signal.aborted) throw error
        },
      )
    }
  } finally {
    payload.db.client.close()
    await payload.destroy()
  }
}

main().catch(() => {
  console.error(
    'Course worker startup or shutdown failed. Check configuration and database migrations.',
  )
  process.exitCode = 1
})
