// @vitest-environment node
import { createClient } from '@libsql/client'
import { configToSchema } from '@payloadcms/graphql'
import {
  createLocalReq,
  getPayload,
  handleEndpoints,
  type Payload,
  type PayloadRequest,
} from 'payload'
import { beforeAll, expect, it } from 'vitest'

import { withCourseTransaction } from '@/lib/trustred/courses/transaction'
import config from '@/payload.config'
import type { User } from '@/payload-types'

let payload: Payload
let admin: User
let course: number
let registration: number
const now = new Date().toISOString()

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
  course = (
    await payload.create({
      collection: 'courses',
      data: {
        title: 'Training',
        slug: 'training',
        description: 'Training',
        location: 'Centre',
        capacity: 1,
        startsAt: now,
        endsAt: '2099-12-01T10:00:00Z',
        revision: 1,
        pricingType: 'free',
        status: 'draft',
      },
    })
  ).id
  const reservation = await payload.create({
    collection: 'course-reservations',
    data: { course, fingerprint: 'fixture' },
  })
  registration = (
    await payload.create({
      collection: 'course-registrations',
      data: {
        course,
        reservation: reservation.id,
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
        status: 'submitted',
        paymentStatus: 'not_required',
      },
    })
  ).id
})

// Exercise the three writes together before the registration workflow is built.
async function decision(req: PayloadRequest, failAfter?: number) {
  const change = await payload.update({
    collection: 'courses',
    req,
    where: { id: { equals: course }, revision: { equals: 1 } },
    data: { revision: 2 },
  })
  if (change.docs.length !== 1) throw new Error('stale revision')
  if (failAfter === 1) throw new Error('injected')
  await payload.create({
    collection: 'course-activity',
    req,
    data: { action: 'test', entityId: String(course), entityType: 'course', occurredAt: now },
  })
  if (failAfter === 2) throw new Error('injected')
  await payload.create({
    collection: 'course-email-outbox',
    req,
    data: { registration, eventKey: 'test', templateKey: 'test', status: 'queued', attempt: 0 },
  })
  if (failAfter === 3) throw new Error('injected')
}

it.each([1, 2, 3])('rolls back after write %i including nested operations', async (step) => {
  const req = await createLocalReq({ user: admin }, payload)
  await expect(
    withCourseTransaction(req, (inner) =>
      withCourseTransaction(inner, (nested) => decision(nested, step)),
    ),
  ).rejects.toThrow('injected')
  expect(req.transactionID).toBeUndefined()
  expect((await payload.findByID({ collection: 'courses', id: course })).revision).toBe(1)
  for (const collection of ['course-activity', 'course-email-outbox'] as const) {
    expect((await payload.count({ collection })).totalDocs).toBe(0)
  }
})

it('isolates other connections and refuses a stale second decision', async () => {
  const other = createClient({ url: process.env.DATABASE_URL! })
  try {
    const second = await createLocalReq({ user: admin }, payload)
    let competing: Promise<unknown> | undefined
    await withCourseTransaction(await createLocalReq({ user: admin }, payload), async (req) => {
      await decision(req)
      expect((await other.execute('SELECT revision FROM courses')).rows[0].revision).toBe(1)
      // Reproduce a second client losing the writer race. Subsequent commits must persist.
      await expect(other.execute('UPDATE courses SET revision = 3')).rejects.toThrow(/locked|busy/i)
      // A separate request competes for the write lock, then sees the new revision.
      competing = expect(withCourseTransaction(second, decision)).rejects.toThrow('stale revision')
      await new Promise((resolve) => setImmediate(resolve))
    })
    await competing
    expect((await other.execute('SELECT revision FROM courses')).rows[0].revision).toBe(2)
    for (const collection of ['course-activity', 'course-email-outbox'] as const) {
      expect((await payload.count({ collection })).totalDocs).toBe(1)
    }
  } finally {
    other.close()
  }
  await payload.update({ collection: 'courses', id: course, data: { revision: 3 } })
  expect((await payload.findByID({ collection: 'courses', id: course })).revision).toBe(3)
})

it('keeps internal collection reads and writes off REST and GraphQL even for course staff', async () => {
  const { schema } = configToSchema(await config)
  for (const root of [schema.getQueryType(), schema.getMutationType()]) {
    expect(Object.keys(root!.getFields()).filter((key) => /course/i.test(key))).toEqual([])
  }
  for (const collection of [
    'courses',
    'course-payments',
    'course-confirmations',
    'course-email-outbox',
  ] as const) {
    for (const method of ['GET', 'POST']) {
      const response = await handleEndpoints({
        config: await config,
        request: new Request('http://localhost/api/' + collection, { method }),
      })
      expect(response.status).toBe(501)
    }
    await expect(
      payload.find({ collection, user: admin, overrideAccess: false }),
    ).rejects.toMatchObject({ status: 403 })
  }
})

it('preserves used images without exposing course metadata to media editors', async () => {
  const data = Buffer.from('synthetic image reference')
  const media = await payload.create({
    collection: 'media',
    data: { alt: 'Training', category: 'general' },
    file: { data, name: 'course-media.txt', mimetype: 'text/plain', size: data.length },
  })
  try {
    await payload.update({ collection: 'courses', id: course, data: { featuredImage: media.id } })
    await expect(payload.delete({ collection: 'media', id: media.id })).rejects.toThrow(
      'still referenced',
    )
  } finally {
    await payload.update({ collection: 'courses', id: course, data: { featuredImage: null } })
    await payload.delete({ collection: 'media', id: media.id })
  }
})

it('rejects a stale grant before running the command', async () => {
  const req = await createLocalReq({ user: admin }, payload)
  await payload.update({ collection: 'users', id: admin.id, data: { roles: ['course-inactive'] } })
  await expect(
    withCourseTransaction(req, async () => {
      throw new Error('must not run')
    }),
  ).rejects.toMatchObject({ status: 403 })
  expect(req.transactionID).toBeUndefined()
})
