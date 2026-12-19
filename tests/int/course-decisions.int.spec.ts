// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'

import { reviewRegistration } from '@/lib/trustred/courses/decisions'
import { registrationDetail, deliveryHistory } from '@/lib/trustred/courses/history'
import { allowedActions, resendTemplate } from '@/lib/trustred/courses/transitions'
import config from '@/payload.config'
import type { CourseRegistration, User } from '@/payload-types'

let cms: Payload
let reviewer: User
let admin: User
let viewer: User

beforeAll(async () => {
  cms = await getPayload({ config: await config })
  const provision = (role: User['roles'][number]) =>
    cms.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        displayName: role,
        email: role + '@example.test',
        password: crypto.randomUUID(),
        roles: [role],
      },
    })
  reviewer = await provision('course-approver')
  admin = await provision('course-admin')
  viewer = await provision('course-viewer')
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
})

const start = '2099-01-01T10:00:00.000Z'
const submitted = '2026-01-01T12:00:00.000Z'
type Status = CourseRegistration['status']

async function setup(capacity = 10, waitingListEnabled = true) {
  const { id: course } = await cms.create({
    collection: 'courses',
    data: {
      title: 'Training',
      slug: crypto.randomUUID(),
      description: 'Training',
      location: 'Centre',
      capacity,
      waitingListEnabled,
      startsAt: start,
      endsAt: '2099-01-01T11:00:00Z',
      revision: 1,
      pricingType: 'free',
      status: 'active',
    },
  })
  return async (status: Status, submittedAt = submitted) => {
    const reservation = await cms.create({
      collection: 'course-reservations',
      data: { course, fingerprint: crypto.randomUUID() },
    })
    return cms.create({
      collection: 'course-registrations',
      depth: 0,
      data: {
        course,
        reservation: reservation.id,
        firstName: 'Test',
        lastName: 'User',
        street: 'Test',
        houseNumber: '1',
        postalCode: '12345',
        city: 'Test',
        email: 'participant@example.test',
        consentAccepted: true,
        submittedAt,
        doubleOptInRequestedAt: submittedAt,
        doubleOptInConfirmedAt: status === 'submitted' ? null : submittedAt,
        status,
        paymentStatus: 'not_required',
        waitingListPosition: status === 'waitlisted' ? 42 : null,
        internalNotes: 'old secret',
        adminMessage: 'old message',
      },
    })
  }
}

async function act(
  row: CourseRegistration,
  action: string,
  user = reviewer,
  adminMessage = ' ',
  internalNotes = '',
) {
  return reviewRegistration(await createLocalReq({ user }, cms), {
    id: row.id,
    courseId: Number(row.course),
    updatedAt: row.updatedAt,
    status: row.status,
    action,
    adminMessage,
    internalNotes,
  })
}

const matrix = [
  ['submitted', ['approve', 'reject'], null],
  ['pending_review', ['approve', 'reject', 'waitlist', 'cancel'], 'registration_received'],
  ['waitlisted', ['promote', 'reject', 'cancel'], 'waitlisted'],
  ['approved', ['waitlist', 'cancel'], 'approved'],
  ['rejected', [], 'rejected'],
  ['cancelled', [], 'cancelled'],
] as const

it.each(matrix)('checks the UI and command matrix for %s', async (status, actions, resend) => {
  expect(allowedActions(status)).toEqual(actions)
  expect(resendTemplate(status)).toBe(resend)
  const register = await setup()
  const next = {
    approve: 'approved',
    reject: 'rejected',
    waitlist: 'waitlisted',
    promote: 'approved',
    cancel: 'cancelled',
    resend: status,
  }
  for (const [action, expected] of Object.entries(next)) {
    const row = await register(status)
    const result = act(row, action)
    if (!(action === 'resend' ? resend : actions.some((a) => a === action))) {
      await expect(result).rejects.toMatchObject({ status: 409 })
      continue
    }
    const saved = await result
    expect(saved.status).toBe(expected)
    if (action !== 'resend') {
      expect(saved).toMatchObject({
        reviewedBy: reviewer.id,
        internalNotes: null,
        adminMessage: null,
      })
      expect(saved.doubleOptInConfirmedAt).toBe(
        status === 'submitted' ? saved.reviewedAt : submitted,
      )
    }
    await expect(act(row, action)).rejects.toMatchObject({ status: 409 })
    const messages = await cms.find({
      collection: 'course-email-outbox',
      depth: 0,
      where: { registration: { equals: row.id } },
    })
    expect(messages.totalDocs).toBe(1)
    expect(messages.docs[0].templateKey).toBe(
      action === 'resend' ? resend : action === 'promote' ? 'promoted' : expected,
    )
    expect(messages.docs[0].text).not.toContain('secret')
    if (action !== 'resend') expect(messages.docs[0].text).not.toContain('old message')
  }
})

it('distinguishes a manual decision from a click and suppresses pending confirmation', async () => {
  const row = await (await setup())('submitted')
  const confirmation = await cms.create({
    collection: 'course-confirmations',
    data: {
      registration: row.id,
      emailNormalized: row.email,
      tokenDigest: 'fixture',
      issuedAt: submitted,
      expiresAt: start,
    },
  })
  const pending = await cms.create({
    collection: 'course-email-outbox',
    data: {
      registration: row.id,
      eventKey: 'fixture',
      templateKey: 'double_opt_in_confirmation',
      confirmationTokenHash: 'fixture',
      text: 'test-link',
      status: 'queued',
      attempt: 0,
    },
  })
  await expect(act(row, 'approve', viewer)).rejects.toMatchObject({ status: 403 })
  const saved = await act(row, 'approve', admin, ' Welcome ', ' private detail ')
  expect(saved).toMatchObject({ adminMessage: 'Welcome', internalNotes: 'private detail' })
  const { docs } = await cms.find({
    collection: 'course-activity',
    where: { entityId: { equals: String(row.id) } },
    depth: 0,
  })
  expect(docs).toMatchObject([
    {
      actor: admin.id,
      action: 'registration.approve',
      oldValue: { status: 'submitted', internalNotes: 'old secret' },
      newValue: { decisionSource: 'manual', internalNotes: 'private detail' },
    },
  ])
  expect(
    await cms.findByID({ collection: 'course-confirmations', id: confirmation.id }),
  ).toMatchObject({ invalidatedAt: saved.reviewedAt })
  expect(await cms.findByID({ collection: 'course-email-outbox', id: pending.id })).toMatchObject({
    status: 'suppressed',
    text: null,
  })
  const messages = await cms.find({
    collection: 'course-email-outbox',
    where: { registration: { equals: row.id }, status: { equals: 'queued' } },
    depth: 0,
  })
  expect(messages.docs[0].text).toContain('Welcome')
  expect(JSON.stringify(messages.docs)).not.toContain('private detail')
})

it('serializes approvals and promotions competing for the last seat', async () => {
  const register = await setup(1)
  const a = await register('pending_review')
  const b = await register('waitlisted')
  const results = await Promise.allSettled([act(a, 'approve'), act(b, 'promote', admin)])
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
  expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
  expect(
    (
      await cms.count({
        collection: 'course-registrations',
        where: { course: { equals: a.course }, status: { equals: 'approved' } },
      })
    ).totalDocs,
  ).toBe(1)
})

it('renumbers imported positions by submission time then id, without automatic promotion', async () => {
  const register = await setup()
  const a = await register('waitlisted')
  const b = await register('waitlisted')
  const first = await register('pending_review', '2025-12-01T12:00:00.000Z')
  const read = (id: number) => cms.findByID({ collection: 'course-registrations', id, depth: 0 })
  expect((await read(a.id)).waitingListPosition).toBe(42)
  const placed = await act(first, 'waitlist')
  expect(placed.waitingListPosition).toBe(1)
  expect((await read(a.id)).waitingListPosition).toBe(2)
  expect((await read(b.id)).waitingListPosition).toBe(3)
  await act(placed, 'cancel')
  expect(await read(a.id)).toMatchObject({ status: 'waitlisted', waitingListPosition: 1 })
  expect((await read(b.id)).waitingListPosition).toBe(2)
  const disabled = await setup(1, false)
  await expect(act(await disabled('pending_review'), 'waitlist')).rejects.toMatchObject({
    status: 409,
  })
})

it('rolls back approval, renumbering and history together when mail cannot be queued', async () => {
  const register = await setup()
  const a = await register('waitlisted')
  const b = await register('waitlisted')
  const db = cms.db.drizzle
  await db.run(
    sql`CREATE TRIGGER reject_review_email BEFORE INSERT ON course_email_outbox BEGIN SELECT RAISE(ABORT, 'reject review email'); END`,
  )
  try {
    await expect(act(a, 'promote')).rejects.toThrow()
    for (const row of [a, b]) {
      expect(
        await cms.findByID({ collection: 'course-registrations', id: row.id, depth: 0 }),
      ).toEqual(row)
    }
    const where = { entityId: { equals: String(a.id) } }
    expect((await cms.count({ collection: 'course-activity', where })).totalDocs).toBe(0)
  } finally {
    await db.run(sql`DROP TRIGGER reject_review_email`)
  }
})

it('merges more than 500 simultaneous history entries without exposing private data to viewers', async () => {
  const row = await (await setup())('submitted')
  await act(row, 'approve', reviewer, 'Welcome', 'private detail')
  const req = await createLocalReq({ user: reviewer }, cms)
  const limited = await createLocalReq({ user: viewer }, cms)
  await expect(registrationDetail(await createLocalReq({}, cms), row.id)).rejects.toMatchObject({
    status: 403,
  })
  await expect(deliveryHistory(limited)).rejects.toMatchObject({ status: 403 })
  const db = cms.db.drizzle
  // A deleted user leaves nullable foreign keys. Historical actor references survive independently.
  await db.run(sql`UPDATE course_activity SET actor_id=NULL,legacy_actor_id='former',occurred_at=${submitted}
 WHERE entity_type='registration' AND entity_id=${String(row.id)}`)
  await db.run(
    sql`UPDATE course_registrations SET reviewed_by_id=NULL,legacy_reviewer_id='former' WHERE id=${row.id}`,
  )
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<501)
 INSERT INTO course_email_logs(registration_id,recipient_email,template_key,subject,delivery_status,attempt,sent_at)
 SELECT ${row.id}, 'private@example.test','approved','private subject','sent',i,${submitted} FROM n`)
  const first = await registrationDetail(req, row.id)
  expect(first?.row).toMatchObject({ legacyReviewerId: 'former', internalNotes: 'private detail' })
  expect(first?.entries[0]).toMatchObject({
    actor: null,
    legacyActor: 'former',
    manual: 1,
    notes: 'private detail',
  })
  const all = []
  for (let page = 1; page <= 11; page++) {
    const result = await registrationDetail(limited, row.id, page)
    expect(result?.confirmationSource).toBe('manual')
    expect(result?.hasNext).toBe(page < 11)
    expect(JSON.stringify(result)).not.toContain('private')
    expect(JSON.stringify(result)).not.toContain('Welcome')
    all.push(...(result?.entries ?? []))
  }
  expect(all).toHaveLength(502)
  expect(all.slice(1).map((entry) => entry.attempt)).toEqual(
    Array.from({ length: 501 }, (_, i) => 501 - i),
  )
  const logs = await deliveryHistory(req)
  expect(logs.docs).toHaveLength(50)
  expect(JSON.stringify(logs.docs)).not.toContain('private')
})

it('audits exactly one simultaneous resend and rejects stale repeats', async () => {
  const row = await (await setup())('approved')
  const rejected = vi.spyOn(cms.logger, 'warn')
  const results = await Promise.allSettled([act(row, 'resend'), act(row, 'resend')])
  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
  await expect(act(row, 'resend')).rejects.toMatchObject({ status: 409 })
  const failures = rejected.mock.calls.filter(
    ([entry]) =>
      typeof entry === 'object' &&
      entry &&
      'event' in entry &&
      entry.event === 'courses.resend_rejected',
  )
  rejected.mockRestore()
  expect(failures).toHaveLength(2)
  expect(failures[0][0]).toEqual({
    event: 'courses.resend_rejected',
    actorId: reviewer.id,
    status: 409,
  })
  const detail = await registrationDetail(await createLocalReq({ user: reviewer }, cms), row.id)
  expect(detail?.confirmationSource).toBeUndefined()
  expect(detail?.entries).toMatchObject([
    { event: 'registration.resend_email', actor: reviewer.displayName, template: 'approved' },
  ])
  expect(
    (
      await cms.count({
        collection: 'course-email-outbox',
        where: { registration: { equals: row.id } },
      })
    ).totalDocs,
  ).toBe(1)
})
