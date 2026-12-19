import { openPaymentCase } from './payment-cases'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'

import { getCoursePermissions } from '@/access/courses'
import { staleWorkerTasks } from './worker-health'

export async function courseOperations(req: PayloadRequest, page = 1, now = new Date()) {
  const { payload } = req
  if (!getCoursePermissions(req.user).canReviewCourses) throw new APIError('Kein Zugriff.', 403)
  // Reviewers need timing and counts, never SMTP settings or actionable message bodies.
  const runs = await payload.findGlobal({
    slug: 'course-settings',
    req,
    overrideAccess: true,
    select: {
      mode: true,
      workerHeartbeatAt: true,
      workerDrainAt: true,
      workerPaymentsAt: true,
      workerNotificationsAt: true,
      workerRemindersAt: true,
      workerRetentionAt: true,
    },
  })
  if (!runs.mode || runs.mode === 'disabled') throw new APIError('Kein Zugriff.', 403)
  const at = now.toISOString()
  const counts = await payload.db.drizzle.get<{
    queued: number
    leased: number
    oldest: string | null
    settlements: number
    review: number
  }>(sql`
    SELECT COUNT(*) AS queued,
      COUNT(*) FILTER (WHERE lease_expires_at > ${at}) AS leased,
      MIN(COALESCE(next_attempt_at, created_at)) FILTER (
        WHERE (lease_expires_at IS NULL OR lease_expires_at <= ${at})
          AND (next_attempt_at IS NULL OR next_attempt_at <= ${at})
      ) AS oldest,
      (SELECT COUNT(*) FROM course_payments WHERE status = 'settlement_pending') AS settlements,
      (SELECT COUNT(*) FROM course_payments p WHERE ${openPaymentCase}) AS review
    FROM course_email_outbox WHERE status = 'queued'
  `)
  const failed = await payload.find({
    collection: 'course-email-outbox',
    depth: 0,
    req,
    overrideAccess: true,
    where: { status: { equals: 'failed' } },
    page,
    limit: 20,
    sort: ['-failedAt', '-id'],
    select: {
      registration: true,
      templateKey: true,
      attempt: true,
      failedAt: true,
      updatedAt: true,
    },
  })
  return {
    runs,
    staleTasks: staleWorkerTasks(runs, now),
    counts,
    oldestMinutes: counts.oldest
      ? Math.floor((now.getTime() - Date.parse(counts.oldest)) / 60000)
      : null,
    failures: failed.docs,
    totalFailures: failed.totalDocs,
    totalPages: failed.totalPages,
  }
}
