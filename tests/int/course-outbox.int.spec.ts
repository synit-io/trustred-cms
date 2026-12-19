// @vitest-environment node
import { workerChild } from '../helpers/workerChild'
import { readyCourses, version } from '../helpers/readyCourses'
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

import { drainOutbox, retryFailedEmail } from '@/lib/trustred/courses/outbox'
import { submitRegistration } from '@/lib/trustred/courses/registration'
import config from '@/payload.config'
import type { CourseEmailOutbox } from '@/payload-types'

let cms: Payload
let course: number
const collection = 'course-email-outbox'
const startsAt = '2099-12-01T10:00:00.000Z'
const email = 'course@example.test'
const accepted = { accepted: [email] }

beforeAll(async () => {
  cms = await getPayload({ config: await config })
  await cms.updateGlobal({
    slug: 'site-settings',
    data: { smtp: { enabled: true, host: 'smtp.example.test', fromEmail: 'staff@example.test' } },
  })
  await cms.updateGlobal({
    slug: 'course-settings',
    data: { mode: 'paused', workerHeartbeatAt: new Date().toISOString() },
  })
  await readyCourses(cms)
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'open' } })
  course = (
    await cms.create({
      collection: 'courses',
      data: {
        title: 'Training',
        description: 'Training',
        slug: 'training',
        location: 'Centre',
        capacity: 8,
        startsAt,
        endsAt: '2099-12-01T12:00:00Z',
        revision: 1,
        pricingType: 'free',
        status: 'active',
        reminderDaysBefore: 2,
      },
    })
  ).id
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

async function request() {
  await submitRegistration(await createLocalReq({}, cms), course, {
    firstName: crypto.randomUUID(),
    lastName: 'Test',
    street: 'Test',
    houseNumber: '1',
    postalCode: '10115',
    city: 'Berlin',
    email,
    disclosureVersion: version,
    consentAccepted: true,
  })
  return (await cms.find({ collection, depth: 0, limit: 1, sort: '-id' })).docs[0]
}
const read = (id: number) => cms.findByID({ collection, id, depth: 0 })
const change = (id: number, data: Partial<CourseEmailOutbox>) =>
  cms.update({ collection, id, depth: 0, data })

it('recovers abandoned claims, sends only once under overlap, and retains the event identity', async () => {
  const job = await request()
  await change(job.id, { leaseOwner: 'gone', leaseExpiresAt: startsAt })
  expect(await drainOutbox(cms)).toBe(0)
  await change(job.id, { leaseExpiresAt: '2000-01-01T00:00:00Z' })
  let overlap = -1
  const smtp = vi.spyOn(cms, 'sendEmail').mockImplementation(async () => {
    overlap = await drainOutbox(cms)
    return accepted
  })
  expect(await drainOutbox(cms)).toBe(1)
  expect(overlap).toBe(0)
  expect(smtp).toHaveBeenCalledTimes(1)
  expect(await read(job.id)).toMatchObject({
    status: 'sent',
    attempt: 1,
    eventKey: job.eventKey,
    text: null,
    html: null,
    leaseOwner: null,
  })
  await expect(
    cms.create({
      collection,
      data: {
        registration: job.registration,
        eventKey: job.eventKey,
        status: 'queued',
        templateKey: job.templateKey,
        attempt: 0,
      },
    }),
  ).rejects.toThrow()
})

it('rejects stale acknowledgements after a new worker takes over', async () => {
  const job = await request()
  const smtp = vi
    .spyOn(cms, 'sendEmail')
    .mockImplementationOnce(async () => {
      await change(job.id, { leaseExpiresAt: '2000-01-01T00:00:00Z' })
      await drainOutbox(cms, 1)
      return { skipped: true }
    })
    .mockResolvedValue(accepted)
  expect(await drainOutbox(cms, 1)).toBe(0)
  expect(smtp).toHaveBeenCalledTimes(2)
  expect(await read(job.id)).toMatchObject({ status: 'sent', attempt: 1 })
  expect(
    (
      await cms.count({
        collection: 'course-email-logs',
        where: { registration: { equals: job.registration } },
      })
    ).totalDocs,
  ).toBe(1)
})

it('backs off on skipped, deferred and thrown delivery, strips diagnostics and audits retries', async () => {
  const job = await request()
  const smtp = vi
    .spyOn(cms, 'sendEmail')
    .mockResolvedValueOnce({ skipped: true })
    .mockResolvedValueOnce({ deferred: true })
    .mockRejectedValue(new Error('private diagnostic'))
  for (let attempt = 1; attempt <= 6; attempt++) {
    const start = Date.now()
    expect(await drainOutbox(cms)).toBe(1)
    const result = await read(job.id)
    expect(result).toMatchObject({
      attempt,
      lastError: 'delivery_failed',
      status: attempt === 6 ? 'failed' : 'queued',
    })
    if (attempt < 6) {
      expect(Date.parse(result.nextAttemptAt!) - start).toBeGreaterThanOrEqual(2 ** attempt * 60000)
      expect(await drainOutbox(cms)).toBe(0)
      await change(job.id, { nextAttemptAt: null })
    }
  }
  const failed = await read(job.id)
  expect(failed.failedAt).toBeTruthy()
  expect(smtp).toHaveBeenCalledTimes(6)
  const logs = await cms.find({
    collection: 'course-email-logs',
    depth: 0,
    where: { registration: { equals: job.registration } },
  })
  expect(logs.totalDocs).toBe(6)
  expect(JSON.stringify(logs.docs)).not.toMatch(/private diagnostic|bestaetigen#/)
  const retry = async (role: 'course-viewer' | 'course-approver') => {
    const user = await cms.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        email: role + '@example.test',
        displayName: role,
        password: crypto.randomUUID(),
        roles: [role],
      },
    })
    return createLocalReq({ user }, cms)
  }
  await expect(
    retryFailedEmail(await retry('course-viewer'), job.id, failed.updatedAt),
  ).rejects.toMatchObject({ status: 403 })
  const req = await retry('course-approver')
  await retryFailedEmail(req, job.id, failed.updatedAt)
  await expect(retryFailedEmail(req, job.id, failed.updatedAt)).rejects.toMatchObject({
    status: 409,
  })
  expect(
    (
      await cms.count({
        collection: 'course-activity',
        where: { action: { equals: 'registration.retry_email' } },
      })
    ).totalDocs,
  ).toBe(1)
  smtp.mockResolvedValue(accepted)
  expect(await drainOutbox(cms)).toBe(1)
  expect(await read(job.id)).toMatchObject({ status: 'sent', attempt: 1, failedAt: null })
})

it('suppresses demo and obsolete confirmations and stops before claiming another job', async () => {
  const demo = await request()
  const obsolete = await request()
  await change(obsolete.id, { confirmationTokenHash: 'expired' })
  const smtp = vi.spyOn(cms, 'sendEmail').mockResolvedValue(accepted)
  vi.stubEnv('DEMO_MODE', 'true')
  expect(await drainOutbox(cms, 200, () => true)).toBe(0)
  expect(await drainOutbox(cms, 1)).toBe(1)
  vi.stubEnv('DEMO_MODE', 'false')
  expect(await drainOutbox(cms)).toBe(1)
  expect(smtp).not.toHaveBeenCalled()
  expect(await read(demo.id)).toMatchObject({ status: 'suppressed', lastError: 'demo', text: null })
  expect(await read(obsolete.id)).toMatchObject({
    status: 'suppressed',
    lastError: 'obsolete',
    text: null,
  })
})

it('suppresses an outdated decision or confirmation body and refreshes reminders at dispatch', async () => {
  const tampered = await request()
  await change(tampered.id, { text: 'obsolete link' })
  const old = await request()
  await change(old.id, {
    templateKey: 'approved',
    text: 'Approved',
    html: null,
    confirmationTokenHash: null,
  })
  await cms.update({
    collection: 'course-registrations',
    id: Number(old.registration),
    data: { status: 'cancelled' },
  })
  const reminder = await request()
  await cms.update({
    collection: 'course-registrations',
    id: Number(reminder.registration),
    data: { status: 'approved' },
  })
  const fields = {
    registration: reminder.registration,
    templateKey: 'course_reminder',
    reminderStartsAt: startsAt,
    reminderDaysBefore: 2,
    subject: 'old subject',
    text: 'old reminder',
    recipientEmail: email,
    status: 'queued' as const,
    attempt: 0,
    eventKey: ['course_reminder', course, startsAt, 2, reminder.registration].join(':'),
  }
  await change(reminder.id, { ...fields, html: null, confirmationTokenHash: null })
  const stale = await cms.create({
    collection,
    data: { ...fields, reminderDaysBefore: 1, eventKey: fields.eventKey + '-old' },
  })
  const smtp = vi.spyOn(cms, 'sendEmail').mockResolvedValue(accepted)
  expect(await drainOutbox(cms)).toBe(4)
  expect(smtp).toHaveBeenCalledTimes(1)
  expect(smtp.mock.calls[0][0].text).toContain('Training')
  expect((await read(reminder.id)).status).toBe('sent')
  for (const job of [old, tampered, stale]) expect((await read(job.id)).status).toBe('suppressed')
})

it('rolls back log and acknowledgement together and can redeliver after SMTP acceptance', async () => {
  const job = await request()
  const smtp = vi.spyOn(cms, 'sendEmail').mockResolvedValue(accepted)
  const db = cms.db.drizzle
  await db.run(
    sql`CREATE TRIGGER reject_ack BEFORE UPDATE ON course_email_outbox WHEN NEW.status = 'sent' BEGIN SELECT RAISE(ABORT, 'reject ack'); END`,
  )
  try {
    await expect(drainOutbox(cms, 1)).rejects.toThrow()
  } finally {
    await db.run(sql`DROP TRIGGER reject_ack`)
  }
  expect(
    (
      await cms.count({
        collection: 'course-email-logs',
        where: { registration: { equals: job.registration } },
      })
    ).totalDocs,
  ).toBe(0)
  expect(await read(job.id)).toMatchObject({ status: 'queued', attempt: 0 })
  await change(job.id, { leaseExpiresAt: '2000-01-01T00:00:00Z' })
  expect(await drainOutbox(cms, 1)).toBe(1)
  expect(smtp).toHaveBeenCalledTimes(2)
  expect((await read(job.id)).status).toBe('sent')
})

it('requires persisted ownership before SMTP even if the claim returned a job', async () => {
  const job = await request()
  const smtp = vi.spyOn(cms, 'sendEmail').mockResolvedValue(accepted)
  const db = cms.db.drizzle
  await db.run(sql`CREATE TRIGGER replace_claim AFTER UPDATE OF lease_owner ON course_email_outbox
    WHEN NEW.lease_owner IS NOT NULL AND NEW.lease_owner != 'replacement'
    BEGIN UPDATE course_email_outbox SET lease_owner='replacement' WHERE id=NEW.id; END`)
  try {
    expect(await drainOutbox(cms, 1)).toBe(0)
    expect(smtp).not.toHaveBeenCalled()
    expect(await read(job.id)).toMatchObject({ status: 'queued', leaseOwner: 'replacement' })
  } finally {
    await db.run(sql`DROP TRIGGER replace_claim`)
  }
})

it('bounds SMTP concurrency and stops starting batches when the cycle budget expires', async () => {
  const jobs = await Promise.all([request(), request(), request()])
  let active = 0,
    peak = 0,
    stopped = false
  const smtp = vi.spyOn(cms, 'sendEmail').mockImplementation(async () => {
    active++
    peak = Math.max(peak, active)
    await new Promise((resolve) => setTimeout(resolve, 30))
    stopped = true
    active--
    return accepted
  })
  expect(await drainOutbox(cms, 200, () => stopped)).toBe(2)
  expect(peak).toBe(2)
  expect(await drainOutbox(cms)).toBe(1)
  expect(smtp).toHaveBeenCalledTimes(3)
  for (const job of jobs) expect((await read(job.id)).status).toBe('sent')
})

it('reclaims a crashed delivery only after lease expiry in a new worker process', async () => {
  const job = await request()
  await expect(workerChild('interrupt')).rejects.toMatchObject({ code: 42 })
  expect((await read(job.id)).leaseOwner).toBeTruthy()
  expect((await workerChild('accept')).stdout).toContain('Sink calls 0')
  await change(job.id, { leaseExpiresAt: '2000-01-01T00:00:00Z' })
  expect((await workerChild('accept')).stdout).toContain('Sink calls 1')
  expect(await read(job.id)).toMatchObject({ status: 'sent', leaseOwner: null, text: null })
  expect(
    (
      await cms.count({
        collection: 'course-email-logs',
        where: { registration: { equals: job.registration }, deliveryStatus: { equals: 'sent' } },
      })
    ).totalDocs,
  ).toBe(1)
}, 60000)
