// @vitest-environment node
import { createClient } from '@libsql/client'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'

import {
  archiveCourse,
  createCourse,
  deleteCourse,
  updateCourse,
} from '@/lib/trustred/courses/lifecycle'
import { withCourseTransaction } from '@/lib/trustred/courses/transaction'
import config from '@/payload.config'
import type { User } from '@/payload-types'

let payload: Payload
let admin: User
const request = () => createLocalReq({ user: admin }, payload)
beforeAll(async () => {
  payload = await getPayload({ config: await config })
  admin = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Manager',
      email: 'manager@example.test',
      password: crypto.randomUUID(),
      roles: ['course-admin'],
    },
  })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
})

function form(title: string, changes: Record<string, string> = {}) {
  const data = new FormData()
  for (const [field, value] of Object.entries({
    title,
    description: 'Training',
    location: 'Centre',
    capacity: '5',
    startsAt: '2099-01-01T11:00',
    endsAt: '2099-01-01T13:00',
    registrationOpensAt: '2020-01-01T01:00',
    registrationClosesAt: '2098-01-01T01:00',
    ...changes,
  }))
    data.set(field, value)
  return data
}

it('records exact committed snapshots once and rejects stale or invalid changes', async () => {
  const course = await createCourse(await request(), form('Winter'))
  const { id } = course
  expect(course.status).toBe('draft')
  await expect(createCourse(await request(), form('Winter'))).rejects.toMatchObject({ status: 409 })
  await expect(
    updateCourse(await request(), id, 1, form('Winter', { featuredImage: '9999' })),
  ).rejects.toMatchObject({ status: 400 })
  const changes = form('Winter', {
    status: 'active',
    location: 'Hall',
    startsAt: '2099-01-01T12:00',
    endsAt: '2099-01-01T14:00',
  })
  const changed = await updateCourse(await request(), id, 1, changes)
  await expect(updateCourse(await request(), id, 1, changes)).rejects.toMatchObject({ status: 409 })
  await expect(deleteCourse(await request(), id, 1)).rejects.toMatchObject({ status: 409 })
  await updateCourse(await request(), id, 2, changes)
  const archived = await archiveCourse(await request(), id, 3)
  expect(await archiveCourse(await request(), id, 4)).toEqual(archived)
  const events = await payload.find({
    collection: 'course-notifications',
    depth: 0,
    sort: 'id',
    where: { course: { equals: id } },
  })
  expect(events.totalDocs).toBe(2)
  expect(events.docs[0]).toMatchObject({
    actor: admin.id,
    event: 'course_critical_update',
    courseSnapshot: changed,
    changes: {
      location: { before: 'Centre', after: 'Hall' },
      startsAt: { before: course.startsAt, after: changed.startsAt },
      endsAt: { before: course.endsAt, after: changed.endsAt },
    },
  })
  expect(events.docs[1]).toMatchObject({ event: 'course_cancelled', courseSnapshot: archived })
  const audit = await payload.find({
    collection: 'course-activity',
    depth: 0,
    sort: 'id',
    where: { entityId: { equals: String(id) } },
  })
  expect(audit.docs.map((row) => row.action)).toEqual([
    'course.created',
    'course.updated',
    'course.updated',
    'course.closed',
  ])
  expect(audit.docs[1]).toMatchObject({
    actor: admin.id,
    occurredAt: events.docs[0].cutoffAt,
    oldValue: course,
    newValue: changed,
  })
  expect((await payload.count({ collection: 'course-email-outbox' })).totalDocs).toBe(0)
})

it.each(['signup', 'checkout'])(
  'preserves a concurrent %s and historical obligations after repricing and closure',
  async (kind) => {
    const { id } = await createCourse(
      await request(),
      form(kind, { status: 'active', pricingType: 'paid', feeAmount: '10' }),
    )
    const other = await request()
    let competing: Promise<unknown> | undefined
    await withCourseTransaction(await request(), async (req) => {
      const reservation = await payload.create({
        collection: 'course-reservations',
        req,
        data: { course: id, fingerprint: kind },
      })
      const ref = { course: id, reservation: reservation.id }
      if (kind === 'signup') {
        const now = new Date().toISOString()
        await payload.create({
          collection: 'course-registrations',
          req,
          data: {
            ...ref,
            firstName: 'Mia',
            lastName: 'Muster',
            street: 'Testweg',
            houseNumber: '1',
            postalCode: '10115',
            city: 'Berlin',
            email: 'mia@example.test',
            consentAccepted: true,
            submittedAt: now,
            doubleOptInRequestedAt: now,
            status: 'approved',
            paymentStatus: 'paid',
            paymentAmountCents: 1000,
          },
        })
      } else {
        await payload.create({
          collection: 'course-payments',
          req,
          data: {
            ...ref,
            reservedRegistrationId: 'reserved',
            registrationInput: {},
            provider: 'demo',
            requestId: 'checkout',
            expectedAmountCents: 1000,
            expectedCurrency: 'EUR',
            status: 'creating',
            revision: 1,
          },
        })
      }
      competing = expect(deleteCourse(other, id, 1)).rejects.toMatchObject({ status: 409 })
      await new Promise((resolve) => setImmediate(resolve))
    })
    await competing
    await updateCourse(await request(), id, 1, form(kind, { status: 'active' }))
    await archiveCourse(await request(), id, 2)
    const where = { course: { equals: id } }
    if (kind === 'signup')
      expect(
        (await payload.find({ collection: 'course-registrations', where })).docs[0],
      ).toMatchObject({ status: 'approved', paymentAmountCents: 1000 })
    else
      expect((await payload.find({ collection: 'course-payments', where })).docs[0]).toMatchObject({
        status: 'creating',
        expectedAmountCents: 1000,
      })
  },
)

it('blocks demo deletion and removes recipientless events without reusing deleted IDs', async () => {
  const { id } = await createCourse(await request(), form('Summer'))
  await archiveCourse(await request(), id, 1)
  vi.stubEnv('DEMO_MODE', 'true')
  try {
    await expect(deleteCourse(await request(), id, 2)).rejects.toMatchObject({ status: 403 })
  } finally {
    vi.unstubAllEnvs()
  }
  await deleteCourse(await request(), id, 2)
  expect(
    (await payload.count({ collection: 'course-notifications', where: { course: { equals: id } } }))
      .totalDocs,
  ).toBe(0)
  expect((await createCourse(await request(), form('Summer'))).id).not.toBe(id)
})

it('rejects a competing reservation after deletion wins the write lock', async () => {
  const { id } = await createCourse(await request(), form('Early deletion', { status: 'active' }))
  const other = await request()
  let competing: Promise<unknown> | undefined
  await withCourseTransaction(await request(), async (req) => {
    await deleteCourse(req, id, 1)
    competing = expect(
      withCourseTransaction(other, (current) =>
        payload.create({
          collection: 'course-reservations',
          req: current,
          data: { course: id, fingerprint: 'late' },
        }),
      ),
    ).rejects.toThrow()
    await new Promise((resolve) => setImmediate(resolve))
  })
  await competing
  const where = { course: { equals: id } }
  expect((await payload.count({ collection: 'course-reservations', where })).totalDocs).toBe(0)
})

it('rolls back changes and activity if the notification cannot be persisted', async () => {
  const course = await createCourse(await request(), form('Rollback'))
  const client = createClient({ url: process.env.DATABASE_URL! })
  try {
    await client.execute(
      "CREATE TRIGGER reject_notice BEFORE INSERT ON course_notifications BEGIN SELECT RAISE(ABORT, 'reject notice'); END",
    )
    await expect(archiveCourse(await request(), course.id, 1)).rejects.toThrow()
    expect(await payload.findByID({ collection: 'courses', id: course.id })).toEqual(course)
    const where = { entityId: { equals: String(course.id) } }
    expect((await payload.count({ collection: 'course-activity', where })).totalDocs).toBe(1)
  } finally {
    await client.execute('DROP TRIGGER IF EXISTS reject_notice')
    client.close()
  }
})
