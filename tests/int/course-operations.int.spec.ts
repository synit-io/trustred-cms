// @vitest-environment node
import { createLocalReq, getPayload } from 'payload'
import { expect, it } from 'vitest'

import { courseOperations } from '@/lib/trustred/courses/operations'
import config from '@/payload.config'

it('reports queue age, leases, failed mail and settlement counts without revealing messages', async () => {
  const payload = await getPayload({ config: await config })
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      roles: ['course-approver'],
      email: 'review@example.test',
      displayName: 'Review',
      password: crypto.randomUUID(),
    },
  })
  const req = await createLocalReq({ user }, payload)
  await expect(courseOperations(req)).rejects.toMatchObject({ status: 403 })
  const now = new Date('2027-01-01T10:00:00Z')
  const past = '2027-01-01T09:30:00Z'
  const future = '2027-01-01T10:20:00Z'
  await payload.updateGlobal({
    slug: 'course-settings',
    data: {
      mode: 'paused',
      workerHeartbeatAt: now.toISOString(),
      notificationEmail: 'hidden@example.test',
    },
  })
  await expect(courseOperations(await createLocalReq({}, payload))).rejects.toMatchObject({
    status: 403,
  })
  await expect(
    courseOperations(
      await createLocalReq({ user: { ...user, roles: ['course-viewer'] } }, payload),
    ),
  ).rejects.toMatchObject({ status: 403 })
  const course = (
    await payload.create({
      collection: 'courses',
      data: {
        title: 'Example',
        slug: 'example',
        description: 'Test',
        location: 'Test',
        startsAt: past,
        endsAt: future,
        capacity: 1,
        status: 'active',
        pricingType: 'free',
        revision: 1,
      },
    })
  ).id
  const reserve = async (fingerprint: string) =>
    (await payload.create({ collection: 'course-reservations', data: { course, fingerprint } })).id
  const registration = (
    await payload.create({
      collection: 'course-registrations',
      data: {
        course,
        reservation: await reserve('person'),
        status: 'approved',
        paymentStatus: 'not_required',
        firstName: 'Example',
        lastName: 'Test',
        email: 'hidden@example.test',
        street: 'Test',
        houseNumber: '1',
        city: 'Test',
        postalCode: '12345',
        consentAccepted: true,
        submittedAt: past,
        doubleOptInRequestedAt: past,
      },
    })
  ).id
  for (const status of ['settlement_pending', 'requires_review', 'finalized'] as const) {
    await payload.create({
      collection: 'course-payments',
      data: {
        course,
        reservation: await reserve(status),
        status,
        provider: 'demo',
        requestId: status,
        registrationInput: {},
        reservedRegistrationId: status,
        expectedAmountCents: 1000,
        expectedCurrency: 'EUR',
        revision: 1,
      },
    })
  }
  for (const [eventKey, nextAttemptAt] of [
    ['overdue', past],
    ['lease', past],
    ['future', future],
    ['failure', past],
  ] as const) {
    await payload.create({
      collection: 'course-email-outbox',
      data: {
        registration,
        templateKey: 'approved',
        eventKey,
        status: eventKey === 'failure' ? 'failed' : 'queued',
        text: 'PRIVATE',
        recipientEmail: 'hidden@example.test',
        nextAttemptAt,
        attempt: 1,
        ...(eventKey === 'lease' && { leaseOwner: 'other', leaseExpiresAt: future }),
      },
    })
  }
  const metrics = await courseOperations(req, 1, now)
  expect(metrics).toMatchObject({
    staleTasks: ['payments', 'notifications', 'drain', 'reminders'],
    oldestMinutes: 30,
    totalFailures: 1,
    counts: { queued: 3, leased: 1, settlements: 1, review: 1 },
  })
  expect(JSON.stringify(metrics)).not.toMatch(/PRIVATE|hidden@example/)
  expect((await courseOperations(req, 1, new Date(future))).staleTasks).toContain('heartbeat')
})
