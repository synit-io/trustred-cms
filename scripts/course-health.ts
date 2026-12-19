import 'dotenv/config'
import { DatabaseSync } from 'node:sqlite'

import { maxHeartbeatAge, staleWorkerTasks } from '../src/lib/trustred/courses/worker-health'
import { courseSchema } from './course-schema'

// Keep probes separate from Payload initialization and never create a missing database.
function check() {
  const url = process.env.DATABASE_URL || 'file:./data/trustred.sqlite'
  if (!url.startsWith('file:')) throw new Error()
  const db = new DatabaseSync(url.slice(5), { readOnly: true })
  try {
    if (!db.prepare('SELECT id FROM payload_migrations WHERE name=?').get(courseSchema)) {
      return ['migrations']
    }
    if (process.argv.includes('--schema')) return []
    const row = db
      .prepare(
        `SELECT mode, worker_heartbeat_at AS workerHeartbeatAt, worker_notifications_at AS workerNotificationsAt,
      worker_payments_at AS workerPaymentsAt, worker_drain_at AS workerDrainAt,
      worker_reminders_at AS workerRemindersAt, worker_retention_at AS workerRetentionAt FROM course_settings LIMIT 1`,
      )
      .get()
    const now = new Date()
    const failures: string[] = []
    if (
      db
        .prepare(
          `SELECT id FROM form_deliveries WHERE status IN ('failed','uncertain','skipped')
    OR (status IN ('queued','sending') AND due < ?) LIMIT 1`,
        )
        .get(new Date(now.getTime() - maxHeartbeatAge).toISOString())
    )
      failures.push('forms')
    if (!row || row.mode === 'disabled') return failures
    failures.push(...staleWorkerTasks(row, now))
    if (
      db
        .prepare(
          `SELECT id FROM course_email_outbox WHERE status='failed' OR
        (status='queued' AND (last_error IS NOT NULL OR coalesce(next_attempt_at,created_at) < ?))
        LIMIT 1`,
        )
        .get(new Date(now.getTime() - maxHeartbeatAge).toISOString())
    )
      failures.push('mail')
    return failures
  } finally {
    db.close()
  }
}

try {
  const failures = check()
  if (failures.length) {
    console.error('Course check failed: ' + failures.join(', '))
    process.exitCode = 1
  }
} catch {
  console.error('Course check failed: database or migrations')
  process.exitCode = 1
}
