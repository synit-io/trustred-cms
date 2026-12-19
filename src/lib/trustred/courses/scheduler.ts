import { sql } from '@payloadcms/db-sqlite'
import type { Payload } from 'payload'

import { isCourseDemo } from './demo'
import { maintainDemo } from './demo-reset'
import { enqueueCourseReminders, processCourseNotifications } from './broadcasts'
import { recoverPayments } from './payments'
import { drainOutbox } from './outbox'
import { retryBusy } from './transaction'

import { dueSlot } from './worker-health'
import { drainFormMail } from '../deferred-email'

// Finish in-flight operations, but stop taking new work once a lane uses its budget.
function bounded(stop: () => boolean, budget: number) {
  const deadline = Date.now() + budget
  return () => stop() || Date.now() >= deadline
}

async function recordRun(
  payload: Payload,
  task: keyof typeof columns,
  now: Date,
  state: 'running' | 'failed' | 'complete' | 'partial',
) {
  const path = '$.' + task
  const at = now.toISOString()
  const rows = await retryBusy(() =>
    payload.db.drizzle.all(sql`UPDATE course_settings
 SET worker_runs=json_set(coalesce(worker_runs,'{}'),${path},json_object('at',${at},'state',${state},
 'failedAt',case when ${state}='failed' then ${at} else json_extract(worker_runs,${path + '.failedAt'}) end))
 WHERE mode IN ('paused','open') AND coalesce(json_extract(worker_runs,${path + '.at'}),'')<=${at} RETURNING id`),
  )
  return rows.length
}

const day = 86_400_000

// Retire at most 100 failed bodies per tick. The unique event identity survives.
// Filtering and mutation share a single statement so a concurrent retry wins safely.
async function retireFailedMail(payload: Payload, now: Date) {
  const cutoff = new Date(now.getTime() - 30 * day).toISOString()
  const rows = await retryBusy(() =>
    payload.db.drizzle.all(sql`
    UPDATE course_email_outbox SET status='suppressed', recipient_email=NULL,
      subject=NULL, text=NULL, html=NULL, confirmation_token_hash=NULL,
      last_error=NULL, updated_at=${now.toISOString()}
    WHERE id IN (
      SELECT id FROM course_email_outbox
      WHERE status='failed' AND julianday(failed_at) <= julianday(${cutoff})
        AND lease_owner IS NULL AND lease_expires_at IS NULL
        AND EXISTS (SELECT 1 FROM course_settings WHERE mode IN ('paused','open'))
      ORDER BY failed_at, id LIMIT 100
    ) RETURNING id`),
  )
  return rows.length
}

const columns = {
  heartbeat: 'worker_heartbeat_at',
  payments: 'worker_payments_at',
  notifications: 'worker_notifications_at',
  reminders: 'worker_reminders_at',
  retention: 'worker_retention_at',
  drain: 'worker_drain_at',
}

// Only advance our own checkpoint. Never write back a stale settings snapshot
// over an operator's change or a more recent cycle from another worker.
async function mark(payload: Payload, task: keyof typeof columns, at: Date) {
  const column = sql.identifier(columns[task])
  const value = at.toISOString()
  await retryBusy(() =>
    payload.db.drizzle.run(sql`UPDATE course_settings SET ${column}=${value}
    WHERE mode IN ('paused','open') AND (${column} IS NULL OR ${column}<${value})`),
  )
}

export async function runCourseCycle(
  payload: Payload,
  now = new Date(),
  shouldStop: () => boolean = () => false,
) {
  const settings = await payload.findGlobal({
    slug: 'course-settings',
    overrideAccess: true,
    select: { mode: true, workerRuns: true, workerRemindersAt: true, workerRetentionAt: true },
  })
  if (shouldStop()) return true
  const forms = () => drainFormMail(payload, undefined, 20, bounded(shouldStop, 30000))
  if (!settings.mode || settings.mode === 'disabled') {
    await forms()
    return true
  }
  if (isCourseDemo()) await maintainDemo('scheduled', now)
  let success = true
  async function task(name: keyof typeof columns, at: Date | null, work: () => Promise<boolean>) {
    if (!at || shouldStop()) return
    try {
      await recordRun(payload, name, now, 'running')
      const done = await work()
      if (shouldStop()) return
      if (done) await mark(payload, name, at)
      await recordRun(payload, name, now, done ? 'complete' : 'partial')
    } catch {
      success = false
      await recordRun(payload, name, now, 'failed')
      const previous = settings.workerRuns
      if (
        previous &&
        typeof previous === 'object' &&
        !Array.isArray(previous) &&
        (previous[name] as { state?: string } | undefined)?.state === 'failed'
      )
        return
      payload.logger.error(
        { event: 'courses.worker_failed', task: name },
        'Course worker task failed',
      )
    }
  }

  await task('heartbeat', now, async () => true)
  const retention = dueSlot(now, 3, settings.workerRetentionAt)
  const reminders = dueSlot(now, 7, settings.workerRemindersAt)
  if (process.env.TRUSTRED_COURSE_FAILURE_RETENTION === 'true') {
    await task('retention', retention, async () => (await retireFailedMail(payload, now)) < 100)
  }
  if (reminders) {
    await task(
      'reminders',
      reminders,
      async () => (await enqueueCourseReminders(payload, reminders, 100, now)).done,
    )
  }
  await task('payments', now, async () => {
    await recoverPayments(payload, now, bounded(shouldStop, 60000))
    return true
  })
  await task('notifications', now, async () => {
    await processCourseNotifications(payload, 100)
    return true
  })
  await task('drain', now, async () => {
    await drainOutbox(payload, 200, bounded(shouldStop, 90000))
    return true
  })
  if (!shouldStop() && !isCourseDemo()) await forms()
  return success
}
