// @vitest-environment node
import { getPayload, type Payload } from 'payload'
import { beforeAll, expect, it } from 'vitest'

import { courseCollections } from '@/collections/Courses'
import config from '@/payload.config'

let payload: Payload
const data = {
  title: 'Training',
  location: 'Centre',
  description: 'Demonstration',
  capacity: 1,
  revision: 1,
  pricingType: 'free' as const,
  status: 'draft' as const,
  startsAt: '2030-01-01T10:00:00Z',
  endsAt: '2030-01-01T11:00:00Z',
}

beforeAll(async () => {
  payload = await getPayload({ config: await config })
})

it('isolates course records from generated APIs, the admin UI and document locks', async () => {
  for (const { slug } of courseCollections) {
    const collection = payload.collections[slug as keyof typeof payload.collections].config
    expect(collection.endpoints).toBe(false)
    expect(collection.graphQL).toBe(false)
    expect(collection.admin.hidden).toBe(true)
    expect(collection.lockDocuments).toBe(false)
    await expect(
      payload.find({ collection: collection.slug, overrideAccess: false }),
    ).rejects.toMatchObject({ status: 403 })
  }
})

it('keeps source identity paired and unique within an installation while allowing native records', async () => {
  const create = (slug: string, sourceId?: string, legacyId?: string) =>
    payload.create({ collection: 'courses', data: { ...data, slug, sourceId, legacyId } })

  await expect(create('unpaired', 'a')).rejects.toThrow('Source and legacy ID')
  await create('first', 'a', '1')
  await expect(create('conflict', 'a', '1')).rejects.toThrow()
  await create('second', 'b', '1')
  await create('native-a')
  await create('native-b')
})

it('enforces a shared duplicate claim and rejects repeated provider identities', async () => {
  const { id: course } = await payload.create({
    collection: 'courses',
    data: { ...data, slug: 'claims' },
  })
  const reserve = (fingerprint: string) =>
    payload.create({ collection: 'course-reservations', data: { course, fingerprint } })
  const one = await reserve('first')
  await expect(reserve('first')).rejects.toThrow()
  const two = await reserve('second')
  const checkout = (reservation: number, orderId?: string, captureId?: string) =>
    payload.create({
      collection: 'course-payments',
      data: {
        course,
        reservation,
        provider: 'paypal',
        revision: 1,
        status: 'creating',
        registrationInput: { course },
        reservedRegistrationId: crypto.randomUUID(),
        requestId: crypto.randomUUID(),
        expectedAmountCents: 500,
        expectedCurrency: 'EUR',
        orderId,
        captureId,
      },
    })
  await checkout(one.id, 'order', 'capture')
  await expect(checkout(two.id, 'order')).rejects.toThrow()
  await expect(checkout(two.id, 'other', 'capture')).rejects.toThrow()
  await checkout(two.id)
  await checkout((await reserve('third')).id)
})

it('prevents even privileged Local API changes to activity history', async () => {
  const collection = 'course-activity'
  const { id } = await payload.create({
    collection,
    data: {
      entityType: 'course',
      entityId: 'legacy',
      action: 'created',
      occurredAt: data.startsAt,
    },
  })
  await expect(payload.update({ collection, id, data: { action: 'changed' } })).rejects.toThrow(
    'append-only',
  )
  await expect(payload.delete({ collection, id })).rejects.toThrow('append-only')
})

it('allows a single confirmation per submission and preserves sent event identities', async () => {
  const { id: course } = await payload.create({
    collection: 'courses',
    data: { ...data, slug: 'mail' },
  })
  const register = async (fingerprint: string) => {
    const { id: reservation } = await payload.create({
      collection: 'course-reservations',
      data: { course, fingerprint },
    })
    return payload.create({
      collection: 'course-registrations',
      data: {
        course,
        reservation,
        firstName: fingerprint,
        lastName: 'Sample',
        street: 'Example',
        houseNumber: '1',
        postalCode: '12345',
        city: 'Berlin',
        email: 'family@example.test',
        consentAccepted: true,
        submittedAt: data.startsAt,
        doubleOptInRequestedAt: data.startsAt,
        status: 'submitted',
        paymentStatus: 'not_required',
      },
    })
  }
  const first = await register('one')
  const reviewer = (email: string) =>
    payload.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        displayName: 'Staff',
        email,
        password: crypto.randomUUID(),
        roles: ['course-approver'],
      },
    })
  const review = (reviewedBy: number) =>
    payload.update({
      collection: 'course-registrations',
      id: first.id,
      data: { reviewedBy },
    })
  const oldUser = await reviewer('old@example.test')
  const newUser = await reviewer('new@example.test')
  expect((await review(oldUser.id)).legacyReviewerId).toBe(`cms:${oldUser.id}`)
  expect((await review(newUser.id)).legacyReviewerId).toBe(`cms:${newUser.id}`)
  await payload.delete({ collection: 'users', id: newUser.id })
  const retained = await payload.findByID({ collection: 'course-registrations', id: first.id })
  expect(retained.legacyReviewerId).toBe(`cms:${newUser.id}`)
  expect(retained.reviewedBy).toBeNull()
  const second = await register('two')
  const confirm = (registration: number, tokenDigest: string) =>
    payload.create({
      collection: 'course-confirmations',
      data: {
        registration,
        tokenDigest,
        emailNormalized: first.email,
        issuedAt: data.startsAt,
        expiresAt: data.endsAt,
      },
    })
  await confirm(first.id, 'first')
  await expect(confirm(first.id, 'second')).rejects.toThrow()
  await expect(confirm(second.id, 'first')).rejects.toThrow()
  await confirm(second.id, 'second')

  const recordDelivery = () =>
    payload.create({
      collection: 'course-email-outbox',
      data: {
        registration: first.id,
        status: 'sent',
        eventKey: 'receipt:1',
        attempt: 1,
        templateKey: 'registration_received',
      },
    })
  await recordDelivery()
  await expect(recordDelivery()).rejects.toThrow()
  await expect(payload.delete({ collection: 'courses', id: course })).rejects.toThrow()
  await expect(
    payload.delete({ collection: 'course-registrations', id: first.id }),
  ).rejects.toThrow()
})
