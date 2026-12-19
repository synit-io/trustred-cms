// @vitest-environment node
import { createLocalReq, getPayload, type Payload, type PayloadRequest } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'
import { paymentReviews, reviewPayment } from '@/lib/trustred/courses/payment-review'
import { courseOperations } from '@/lib/trustred/courses/operations'
import { recheckPayment } from '@/lib/trustred/courses/payments'
import { registrationExport } from '@/lib/trustred/courses/registration-export'
import config from '@/payload.config'

let cms: Payload
let admin: PayloadRequest
let reviewer: PayloadRequest
let viewer: PayloadRequest
let course: number
beforeAll(async () => {
  cms = await getPayload({ config: await config })
  async function actor(role: 'course-admin' | 'course-approver' | 'course-viewer') {
    const user = await cms.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        roles: [role],
        displayName: role,
        email: role + '@example.test',
        password: crypto.randomUUID(),
      },
    })
    return createLocalReq({ user }, cms)
  }
  admin = await actor('course-admin')
  reviewer = await actor('course-approver')
  viewer = await actor('course-viewer')
  await expect(paymentReviews(admin)).rejects.toMatchObject({ status: 403 })
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  course = (
    await cms.create({
      collection: 'courses',
      data: {
        title: 'Review',
        slug: 'review',
        description: 'Test',
        location: 'Berlin',
        capacity: 1,
        pricingType: 'free',
        status: 'archived',
        startsAt: '2026-01-01T10:00:00Z',
        endsAt: '2026-01-01T11:00:00Z',
        revision: 1,
      },
    })
  ).id
})

async function payment(name: string) {
  const reservation = (
    await cms.create({ collection: 'course-reservations', data: { course, fingerprint: name } })
  ).id
  return cms.create({
    collection: 'course-payments',
    depth: 0,
    data: {
      course,
      reservation,
      status: 'requires_review',
      provider: 'paypal',
      paymentEnvironment: 'sandbox',
      orderId: 'ORDER-' + name,
      pendingId: name,
      requestId: name,
      reservedRegistrationId: name,
      registrationInput: { email: 'hidden@example.test' },
      expectedAmountCents: 1200,
      expectedCurrency: 'EUR',
      revision: 1,
      reviewReason: 'Uncertain',
    },
  })
}

it('limits payment search and refuses unverified or stale resolutions', async () => {
  const { id } = await payment('manual')
  await expect(paymentReviews(viewer)).rejects.toMatchObject({ status: 403 })
  await expect(reviewPayment(reviewer, id, 1, 'assign')).rejects.toMatchObject({ status: 403 })
  await reviewPayment(admin, id, 1, 'assign')
  await expect(reviewPayment(admin, id, 1, 'resolve', 'proof')).rejects.toMatchObject({
    status: 409,
  })
  await expect(reviewPayment(admin, id, 2, 'resolve', 'proof')).rejects.toMatchObject({
    status: 409,
  })
  const list = await paymentReviews(reviewer, 'order-manual')
  expect(list.docs).toMatchObject([{ id, reviewer: 'course-admin', reviewReason: 'Uncertain' }])
  expect(JSON.stringify(list)).not.toContain('hidden')
})

it.each(['DECLINED', 'DENIED', 'FAILED', 'REFUNDED', 'REVERSED'])(
  'checks %s by lookup alone and records a separate review decision',
  async (status) => {
    const { id, orderId } = await payment(status)
    const capture = vi.fn()
    const lookup = vi.fn(async () => ({
      orderId: orderId!,
      customId: status,
      captureId: 'CAP-' + status,
      status,
      currency: 'EUR',
      amountCents: 1200,
    }))
    const provider = { lookup, capture, createOrder: vi.fn() }
    await expect(recheckPayment(viewer, id, 1, provider)).rejects.toMatchObject({ status: 403 })
    const checked = await recheckPayment(reviewer, id, 1, provider)
    expect(checked).toMatchObject({ status: 'requires_review', captureStatus: status })
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(capture).not.toHaveBeenCalled()
    const {
      docs: [entry],
    } = await paymentReviews(admin, 'CAP-' + status)
    expect(entry.lastLookupAt).toBeTruthy()
    expect(entry.observedStatus).toBe(status)
    await reviewPayment(admin, id, entry.revision, 'assign')
    await reviewPayment(admin, id, entry.revision + 1, 'resolve', 'Report 1')
    expect((await paymentReviews(admin, 'CAP-' + status)).total).toBe(0)
    const {
      docs: [done],
    } = await paymentReviews(admin, 'CAP-' + status, 'resolved')
    expect(done).toMatchObject({ resolution: 'Report 1', registrationId: null })
    const history = await cms.count({
      collection: 'course-activity',
      where: {
        entityType: { equals: 'payment' },
        entityId: { equals: String(id) },
        action: { equals: 'payment.resolve' },
        actor: { equals: admin.user!.id },
      },
    })
    expect(history.totalDocs).toBe(1)
    await reviewPayment(admin, id, done.revision, 'reopen')
    expect((await paymentReviews(admin, 'CAP-' + status)).total).toBe(1)
  },
)

it('compares gross captured and registered amounts against CSV after a fee change', async () => {
  const p = await payment('paid')
  const now = new Date().toISOString()
  const row = await cms.create({
    collection: 'course-registrations',
    data: {
      course,
      reservation: Number(p.reservation),
      firstName: 'Test',
      lastName: 'Example',
      email: 'test@example.test',
      street: 'Test',
      houseNumber: '1',
      postalCode: '10115',
      city: 'Berlin',
      consentAccepted: true,
      submittedAt: now,
      doubleOptInRequestedAt: now,
      status: 'cancelled',
      paymentStatus: 'paid',
      paymentAmountCents: 1200,
      paymentCurrency: 'EUR',
      paymentCaptureId: 'C-1',
      paymentProvider: 'paypal',
      paymentPaidAt: now,
    },
  })
  await cms.update({
    collection: 'course-payments',
    id: p.id,
    data: {
      registration: row.id,
      status: 'finalized',
      captureId: 'C-1',
      captureStatus: 'COMPLETED',
      capturedAmountCents: 1200,
      capturedCurrency: 'EUR',
      paidAt: now,
    },
  })
  const { totals } = await paymentReviews(reviewer)
  expect(totals).toEqual([
    {
      provider: 'paypal',
      environment: 'sandbox',
      currency: 'EUR',
      captured: 1200,
      registered: 1200,
    },
  ])
  expect(await (await registrationExport(reviewer, new URLSearchParams())).text()).toContain(
    ',1200,EUR,"{""EUR"":1200}"',
  )
})

it('separates released reservations from review closures and blocks reopening them', async () => {
  const before = (await courseOperations(admin)).counts.review
  const p = await payment('released')
  await cms.update({
    collection: 'course-reservations',
    id: Number(p.reservation),
    data: { fingerprint: 'released:' + p.id },
  })
  await cms.update({
    collection: 'course-payments',
    id: p.id,
    data: { resolvedAt: new Date().toISOString(), resolution: 'Expired' },
  })
  expect((await paymentReviews(admin, 'ORDER-released', 'released')).docs).toMatchObject([
    { id: p.id, released: 1 },
  ])
  expect((await paymentReviews(admin, 'ORDER-released', 'resolved')).docs).toHaveLength(0)
  expect((await courseOperations(admin)).counts.review).toBe(before)
  await expect(reviewPayment(admin, p.id, 1, 'reopen')).rejects.toMatchObject({ status: 409 })
})

it('preserves both capture references and rejects closing a contradictory observation', async () => {
  const p = await payment('conflict')
  await cms.update({
    collection: 'course-payments',
    id: p.id,
    data: { captureId: 'first-id', captureStatus: 'PENDING' },
  })
  const checked = await recheckPayment(admin, p.id, 1, {
    lookup: async () => ({
      orderId: p.orderId!,
      customId: p.pendingId!,
      status: 'DENIED',
      captureId: 'different-id',
      currency: 'EUR',
      amountCents: 1200,
    }),
    capture: vi.fn(),
    createOrder: vi.fn(),
  })
  const { docs } = await paymentReviews(admin, 'different-id')
  expect(docs).toMatchObject([{ captureId: 'first-id', observedId: 'different-id' }])
  await reviewPayment(admin, p.id, checked!.revision, 'assign')
  await expect(
    reviewPayment(admin, p.id, checked!.revision + 1, 'resolve', 'Conflicting'),
  ).rejects.toMatchObject({ status: 409 })
})

it('surfaces a conflicting stale response without overwriting a finalized payment', async () => {
  const p = await payment('late')
  await cms.update({
    collection: 'course-payments',
    id: p.id,
    data: { status: 'finalized', captureId: 'current' },
  })
  await cms.create({
    collection: 'course-activity',
    data: {
      entityType: 'payment',
      entityId: String(p.id),
      action: 'payment.late_observation',
      occurredAt: new Date().toISOString(),
      newValue: { observation: { captureId: 'current', additionalCaptures: ['late-capture'] } },
    },
  })
  expect((await paymentReviews(reviewer, 'late-capture')).docs).toMatchObject([
    { id: p.id, status: 'finalized', captureId: 'current', lateCaptures: 'late-capture' },
  ])
})

it('closes only reviewed late evidence and counts new conflicts once', async () => {
  const p = await payment('audited')
  await cms.update({
    collection: 'course-payments',
    id: p.id,
    data: { status: 'finalized', captureId: 'original' },
  })
  const before = (await courseOperations(admin)).counts.review
  const add = (captureId: string) =>
    cms.create({
      collection: 'course-activity',
      data: {
        entityType: 'payment',
        entityId: String(p.id),
        action: 'payment.late_observation',
        occurredAt: new Date().toISOString(),
        newValue: { observation: { captureId } },
      },
    })
  await add('first')
  expect((await courseOperations(admin)).counts.review).toBe(before + 1)
  await reviewPayment(admin, p.id, 1, 'takeLate', '', 'first')
  await expect(reviewPayment(reviewer, p.id, 2, 'dispose', 'proof', 'first')).rejects.toMatchObject(
    { status: 403 },
  )
  await reviewPayment(admin, p.id, 2, 'dispose', 'proof', 'first')
  await add('first')
  expect((await courseOperations(admin)).counts.review).toBe(before)
  await add('second')
  await expect(reviewPayment(admin, p.id, 3, 'dispose', 'proof', 'first')).rejects.toMatchObject({
    status: 409,
  })
  expect((await paymentReviews(admin, 'ORDER-audited')).docs).toMatchObject([
    { lateCaptures: 'second', status: 'finalized', captureId: 'original' },
  ])
  expect((await courseOperations(admin)).counts.review).toBe(before + 1)
})
