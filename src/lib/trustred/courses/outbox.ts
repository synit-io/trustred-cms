import { randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, createLocalReq, type Payload, type PayloadRequest } from 'payload'

import type { CourseEmailOutbox } from '@/payload-types'
import { getPublicOrigin } from '../environment'
import { digest } from './confirmation-mail'
import { parseMailbox } from './intake'
import { isCourseDemo } from './lifecycle'
import { getCourseMode } from './settings'
import { renderReminder, reminderEventKey } from './templates'
import { retryBusy, withRegistrationTransaction, withReviewTransaction } from './transaction'

const collection = 'course-email-outbox'
const leaseMs = 120_000
const maxAttempts = 6

type Outcome = 'sent' | 'failed' | 'demo' | 'obsolete'
type Job = CourseEmailOutbox

function registrationId(job: Job) {
  return typeof job.registration === 'number' ? job.registration : job.registration.id
}

async function prepare(req: PayloadRequest, job: Job): Promise<Job | null> {
  if ((job.sourceId || job.legacyId) && job.templateKey === 'double_opt_in_confirmation')
    return null
  const options = { req, depth: 0, overrideAccess: true }
  const registration = await req.payload.findByID({
    collection: 'course-registrations',
    id: registrationId(job),
    ...options,
  })
  const address = job.recipientEmail?.trim().toLowerCase()
  if (job.templateKey === 'admin_new_registration') {
    const settings = await req.payload.findGlobal({
      slug: 'course-settings',
      ...options,
      select: { notificationEmail: true },
    })
    return address && address === settings.notificationEmail?.trim().toLowerCase() ? job : null
  }
  if (address !== registration.email.trim().toLowerCase()) return null
  if (
    ['approved', 'rejected', 'cancelled', 'waitlisted'].includes(job.templateKey) &&
    job.templateKey !== registration.status
  )
    return null
  if (job.templateKey === 'promoted' && registration.status !== 'approved') return null

  if (job.templateKey === 'double_opt_in_confirmation') {
    const url = job.text?.trim().split('\n').at(-1)
    const prefix = getPublicOrigin() + '/kurse/bestaetigen#'
    if (
      !url?.startsWith(prefix) ||
      digest(url.slice(prefix.length)) !== job.confirmationTokenHash ||
      (job.html && !job.html.includes('href="' + url + '"'))
    )
      return null
    if (
      !job.confirmationTokenHash ||
      registration.status !== 'submitted' ||
      registration.doubleOptInConfirmedAt
    )
      return null
    const {
      docs: [link],
    } = await req.payload.find({
      collection: 'course-confirmations',
      ...options,
      limit: 1,
      where: { registration: { equals: registration.id } },
    })
    if (
      !link ||
      link.sourceId ||
      link.legacyId ||
      link.tokenDigest !== job.confirmationTokenHash ||
      link.emailNormalized !== address ||
      link.invalidatedAt ||
      link.usedAt ||
      !(Date.parse(link.expiresAt) > Date.now())
    )
      return null
    return job
  }
  if (
    job.templateKey === 'course_reminder' ||
    job.templateKey === 'course_critical_update' ||
    job.templateKey === 'course_cancelled'
  ) {
    if (registration.status !== 'approved') return null
    const course = await req.payload.findByID({
      collection: 'courses',
      ...options,
      id: typeof registration.course === 'number' ? registration.course : registration.course.id,
    })
    if (job.templateKey === 'course_cancelled') return course.status === 'archived' ? job : null
    if (job.templateKey === 'course_critical_update') return course.status === 'active' ? job : null
    if (
      job.eventKey !== reminderEventKey(course, registration) ||
      course.status !== 'active' ||
      !course.reminderDaysBefore ||
      course.reminderDaysBefore !== job.reminderDaysBefore ||
      course.startsAt !== job.reminderStartsAt ||
      !(Date.parse(course.startsAt) > Date.now())
    )
      return null
    return { ...job, ...(await renderReminder(req, registration, course)) }
  }
  return job
}

// Claim one job in a single committed statement. A transaction-local Payload
// update is not proof of durable ownership when another process holds SQLite.
async function claim(payload: Payload) {
  const owner = randomUUID()
  const now = new Date().toISOString()
  const expires = new Date(Date.now() + leaseMs).toISOString()
  const db = payload.db.drizzle
  const [claimed] = await retryBusy(() =>
    db.all<{ id: number }>(sql`
    UPDATE course_email_outbox SET lease_owner=${owner}, lease_expires_at=${expires}, updated_at=${now}
    WHERE id = (
      SELECT id FROM course_email_outbox
      WHERE status='queued'
        AND (next_attempt_at IS NULL OR next_attempt_at <= ${now})
        AND (lease_expires_at IS NULL OR lease_expires_at <= ${now})
        AND EXISTS (SELECT 1 FROM course_settings WHERE mode IN ('paused','open'))
      ORDER BY next_attempt_at, id LIMIT 1
    ) RETURNING id`),
  )
  if (!claimed) return null
  const req = await createLocalReq({}, payload)
  const job = await payload.findByID({
    collection,
    id: claimed.id,
    req,
    depth: 0,
    overrideAccess: true,
  })
  if (job.leaseOwner !== owner || job.status !== 'queued') return null
  const message = await prepare(req, job)
  // Reissue can invalidate a claim while its message is being prepared.
  const current = await db.get(sql`SELECT id FROM course_email_outbox
    WHERE id=${job.id} AND status='queued' AND lease_owner=${owner}
      AND lease_expires_at > ${new Date().toISOString()}
      AND EXISTS (SELECT 1 FROM course_settings WHERE mode IN ('paused','open'))`)
  return current ? { job: message ?? job, eligible: !!message } : null
}

async function deliver(payload: Payload, job: Job): Promise<Outcome> {
  if (isCourseDemo()) return 'demo'
  if (!job.subject || !job.text || !job.recipientEmail) return 'failed'
  try {
    const result: unknown = await payload.sendEmail({
      to: parseMailbox(job.recipientEmail),
      subject: job.subject,
      text: job.text,
      html: job.html ?? undefined,
    })
    // The CMS adapter also returns { skipped: true } or { deferred: true }.
    if (
      result &&
      typeof result === 'object' &&
      'accepted' in result &&
      Array.isArray(result.accepted) &&
      result.accepted.length === 1
    )
      return 'sent'
  } catch {
    // SMTP errors can contain addresses, message bodies or confirmation links.
  }
  return 'failed'
}

async function acknowledge(payload: Payload, job: Job, outcome: Outcome) {
  return withRegistrationTransaction(await createLocalReq({}, payload), async (req) => {
    const options = { req, depth: 0, overrideAccess: true }
    const current = await payload.findByID({
      collection,
      ...options,
      id: job.id,
      disableErrors: true,
    })
    if (
      !current ||
      current.status !== 'queued' ||
      current.leaseOwner !== job.leaseOwner ||
      !current.leaseExpiresAt ||
      Date.parse(current.leaseExpiresAt) <= Date.now()
    )
      return false
    const now = new Date().toISOString()
    const suppressed = outcome === 'demo' || outcome === 'obsolete'
    const attempt = current.attempt + (suppressed ? 0 : 1)
    const status = suppressed
      ? 'suppressed'
      : outcome === 'sent'
        ? 'sent'
        : attempt >= maxAttempts
          ? 'failed'
          : 'queued'
    const lastError = outcome === 'failed' ? 'delivery_failed' : suppressed ? outcome : null
    if (job.recipientEmail && job.subject) {
      await payload.create({
        collection: 'course-email-logs',
        ...options,
        data: {
          registration: registrationId(job),
          recipientEmail: job.recipientEmail,
          subject: job.subject,
          templateKey: job.templateKey,
          attempt,
          sentAt: now,
          deliveryStatus: status === 'queued' ? 'failed' : status,
          errorMessage: lastError,
        },
      })
    }
    await payload.update({
      collection,
      ...options,
      id: job.id,
      data: {
        status,
        attempt,
        lastError,
        leaseOwner: null,
        leaseExpiresAt: null,
        failedAt: status === 'failed' ? now : null,
        nextAttemptAt:
          status === 'queued' ? new Date(Date.now() + 2 ** attempt * 60_000).toISOString() : null,
        // Retain the unique event key permanently, but discard delivered or obsolete content.
        ...(status === 'sent' || suppressed
          ? {
              recipientEmail: null,
              subject: null,
              text: null,
              html: null,
              confirmationTokenHash: null,
            }
          : {}),
      },
    })
    return true
  })
}

export async function drainOutbox(payload: Payload, limit = 200, shouldStop = () => false) {
  if ((await getCourseMode(payload)) === 'disabled') return 0
  let processed = 0
  // Keep writes sequential on the SQLite connection. Only the two SMTP
  // operations overlap, outside the claim and acknowledgement transactions.
  const maximum = Math.min(limit, 200)
  while (processed < maximum && !shouldStop()) {
    const jobs = []
    for (let i = 0; i < Math.min(2, maximum - processed) && !shouldStop(); i++) {
      const claimed = await claim(payload)
      if (!claimed) break
      jobs.push(claimed)
    }
    if (!jobs.length) break
    const outcomes = await Promise.all(
      jobs.map(async ({ job, eligible }): Promise<Outcome | null> => {
        if (!job.leaseExpiresAt || Date.parse(job.leaseExpiresAt) <= Date.now()) return null
        return eligible ? deliver(payload, job) : 'obsolete'
      }),
    )
    let lost = false
    for (const [index, { job }] of jobs.entries()) {
      const outcome = outcomes[index]
      if (outcome && (await acknowledge(payload, job, outcome))) processed++
      else lost = true
    }
    if (lost) break
  }
  return processed
}

export async function retryFailedEmail(req: PayloadRequest, id: number, updatedAt: string) {
  await withReviewTransaction(req, async (current) => {
    const options = { req: current, overrideAccess: true, depth: 0 }
    const { payload, user } = current
    if (!Number.isSafeInteger(id) || id < 1) throw new APIError('Ungültiger Auftrag.', 400)
    const job = await payload.findByID({ collection, ...options, id, disableErrors: true })
    if (
      !job ||
      job.status !== 'failed' ||
      !job.text ||
      !job.recipientEmail ||
      !job.subject ||
      job.updatedAt !== updatedAt
    )
      throw new APIError('Auftrag nicht mehr verfügbar.', 409)
    const now = new Date().toISOString()
    await payload.update({
      collection,
      ...options,
      id,
      data: {
        status: 'queued',
        attempt: 0,
        lastError: null,
        failedAt: null,
        nextAttemptAt: now,
      },
    })
    await payload.create({
      collection: 'course-activity',
      ...options,
      data: {
        entityType: 'registration',
        entityId: String(registrationId(job)),
        actor: user!.id,
        occurredAt: now,
        action: 'registration.retry_email',
        newValue: { jobId: id, templateKey: job.templateKey },
      },
    })
  })
}
