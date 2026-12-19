// @vitest-environment node
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'

import { courseOverview, getCourse, listCourses } from '@/lib/trustred/courses/queries'
import config from '@/payload.config'

let payload: Payload
let req: PayloadRequest
const zone = 'Europe/Berlin'

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Viewer',
      email: 'viewer@example.test',
      password: crypto.randomUUID(),
      roles: ['course-viewer'],
    },
  })
  req = await createLocalReq({ user }, payload)
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
})

it('restricts reads to authorized course staff on enabled sites', async () => {
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'disabled' } })
  await expect(courseOverview(req)).rejects.toMatchObject({ status: 403 })
  await expect(listCourses(req, {}, zone)).rejects.toMatchObject({ status: 403 })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  const anonymous = await createLocalReq({}, payload)
  await expect(getCourse(anonymous, 1)).rejects.toMatchObject({ status: 403 })
  await expect(listCourses(anonymous, {}, zone)).rejects.toMatchObject({ status: 403 })
  expect(await getCourse(req, 999)).toBeNull()
})

it('matches direct counts after approval, promotion, cancellation and archive', async () => {
  const { id } = await payload.create({
    collection: 'courses',
    data: {
      title: 'Night',
      slug: 'night',
      description: 'Training',
      location: 'Centre',
      startsAt: '2099-05-01T22:30:00Z',
      endsAt: '2099-05-02T03:00:00Z',
      capacity: 1,
      waitingListEnabled: true,
      revision: 1,
      pricingType: 'free',
      status: 'active',
    },
  })
  async function register(fingerprint: string) {
    const reservation = await payload.create({
      collection: 'course-reservations',
      data: { course: id, fingerprint },
    })
    const now = new Date().toISOString()
    return payload.create({
      collection: 'course-registrations',
      data: {
        course: id,
        reservation: reservation.id,
        firstName: 'Test',
        lastName: 'User',
        street: 'Test',
        houseNumber: '1',
        postalCode: '12345',
        city: 'Test',
        email: fingerprint + '@example.test',
        consentAccepted: true,
        submittedAt: now,
        doubleOptInRequestedAt: now,
        status: 'waitlisted',
        paymentStatus: 'not_required',
      },
    })
  }
  async function check(approved: number, waitlisted: number, waitingListAvailable: boolean) {
    const { totalDocs } = await payload.count({
      collection: 'course-registrations',
      where: { course: { equals: id }, status: { equals: 'approved' } },
    })
    expect(totalDocs).toBe(approved)
    expect(await getCourse(await createLocalReq({ user: req.user! }, payload), id)).toMatchObject({
      total: 2,
      approved,
      waitlisted,
      remaining: Math.max(0, 1 - approved),
      waitingListAvailable,
    })
  }
  const a = await register('a')
  const b = await register('b')
  const dashboard = await courseOverview(req)
  expect(dashboard).toMatchObject({
    totals: { total: 2, approved: 0, pending: 0, unconfirmed: 0, waitlisted: 2 },
    upcoming: [{ id, title: 'Night' }],
    operations: null,
  })
  const reviewer = await createLocalReq(
    { user: { ...req.user!, roles: ['course-approver'] } },
    payload,
  )
  expect((await courseOverview(reviewer)).operations).toEqual({ failed: 0, review: 0, pending: 0 })
  expect((await courseOverview(req, new Date('2099-05-01T22:30:01Z'))).upcoming).toEqual([])
  await check(0, 2, false)
  await payload.update({
    collection: 'course-registrations',
    id: a.id,
    data: { status: 'approved' },
  })
  await check(1, 1, true)
  await payload.update({
    collection: 'course-registrations',
    id: b.id,
    data: { status: 'approved' },
  })
  await check(2, 0, true)
  await payload.update({
    collection: 'course-registrations',
    id: a.id,
    data: { status: 'cancelled' },
  })
  await check(1, 0, true)
  await payload.update({ collection: 'courses', id, data: { status: 'archived' } })
  await check(1, 0, false)
  expect(await courseOverview(req)).toMatchObject({
    upcoming: [],
    totals: { approved: 1, waitlisted: 0 },
  })
  const filtered = await listCourses(
    req,
    { from: '2099-05-02', to: '2099-05-02', status: 'archived' },
    zone,
  )
  expect(filtered.docs).toMatchObject([{ id, approved: 1 }])
  expect((await listCourses(req, { to: '2099-05-01' }, zone)).totalDocs).toBe(0)
})

it('loads one page of a thousand courses using a single indexed aggregation', async () => {
  const db = payload.db.drizzle
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<1000)
    INSERT INTO courses (title, slug, description, location, starts_at, ends_at, capacity)
    SELECT 'First aid', 'batch-' || i, 'Training', 'Centre', '2099-01-01T12:00:00.000Z', '2099-01-01T14:00:00.000Z', 20 FROM n`)
  const aggregate = vi.spyOn(db, 'all')
  try {
    const page = await listCourses(req, { page: 40, status: 'draft' }, zone)
    expect(page).toMatchObject({ totalDocs: 1000, totalPages: 40, page: 40 })
    expect(page.docs).toHaveLength(25)
    expect(page.docs.every((item) => item.total === 0 && item.remaining === 20)).toBe(true)
    expect(aggregate).toHaveBeenCalledTimes(1)
    const plan = await db.all<{ detail: string }>(
      sql`EXPLAIN QUERY PLAN ${aggregate.mock.calls[0][0]}`,
    )
    expect(
      plan.some(({ detail }) => detail.includes('COVERING INDEX course_status_submittedAt_idx')),
    ).toBe(true)
  } finally {
    aggregate.mockRestore()
  }
})
