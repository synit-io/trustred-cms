// @vitest-environment node
import { workerChild } from '../helpers/workerChild'
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, expect, it, vi } from 'vitest'

import { cancelPayment, returnPayment, recoverPayments } from '@/lib/trustred/courses/payments'
import { registrationFingerprint } from '@/lib/trustred/courses/registration'
import { registrationExport } from '@/lib/trustred/courses/registration-export'
import type { PayPalObservation, PayPalProvider } from '@/lib/trustred/courses/paypal'
import config from '@/payload.config'

let payload: Payload
const collection = 'course-payments'
const past = '2020-01-01T10:00:00.000Z'
const paidAt = '2020-01-01T10:01:00.000Z'

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
})

async function checkout() {
  const pendingId = crypto.randomUUID()
  const orderId = 'order-' + pendingId
  const course = await payload.create({
    collection: 'courses',
    data: {
      title: 'Paid',
      slug: pendingId,
      description: 'Paid',
      location: 'Centre',
      capacity: 1,
      startsAt: past,
      endsAt: paidAt,
      status: 'archived',
      pricingType: 'free',
      revision: 1,
    },
  })
  const input = {
    firstName: 'Test',
    lastName: 'Paid',
    email: pendingId + '@example.test',
    street: 'Street',
    houseNumber: '1',
    postalCode: '12345',
    city: 'City',
    consentAccepted: true,
  }
  const fingerprint = registrationFingerprint(course.id, input)
  const reservation = await payload.create({
    collection: 'course-reservations',
    data: { course: course.id, fingerprint },
  })
  const p = await payload.create({
    collection,
    data: {
      pendingId,
      orderId,
      provider: 'paypal',
      paymentEnvironment: 'sandbox',
      course: course.id,
      reservation: reservation.id,
      registrationInput: input,
      reservedRegistrationId: crypto.randomUUID(),
      captureStateVersion: 1,
      captureRequestId: 'capture-' + pendingId,
      requestId: pendingId,
      expectedAmountCents: 3900,
      expectedCurrency: 'EUR',
      status: 'checkout_created',
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      revision: 1,
    },
  })
  const approved: PayPalObservation = {
    orderId,
    customId: pendingId,
    status: 'APPROVED',
    captureId: '',
    amountCents: 3900,
    currency: 'EUR',
  }
  const completed = { ...approved, status: 'COMPLETED', captureId: 'receipt-' + pendingId, paidAt }
  const client = {
    createOrder: vi.fn<PayPalProvider['createOrder']>(),
    lookup: vi.fn<PayPalProvider['lookup']>().mockResolvedValue(approved),
    capture: vi.fn<PayPalProvider['capture']>().mockResolvedValue(completed),
  }
  const callback = () => returnPayment(payload, pendingId, orderId, client)
  const cancel = () => cancelPayment(payload, pendingId, orderId, client)
  const read = () => payload.findByID({ collection, id: p.id, depth: 0 })
  const recover = () => recoverPayments(payload, new Date(), () => false, client)
  const due = () =>
    payload.update({ collection, id: p.id, data: { reconcileAfter: past, expiresAt: past } })
  return { p, client, callback, cancel, read, recover, due, completed, course, input, reservation }
}

it('resumes reconciliation after a process exits during provider lookup without recapturing', async () => {
  const { callback, client, read, recover, due, course, completed } = await checkout()
  client.capture.mockRejectedValue(new Error('lost response'))
  expect((await callback())?.status).toBe('capture_started')
  await due()
  await expect(workerChild('payment')).rejects.toMatchObject({ code: 43 })
  expect((await read()).reconcileOwner).toBeTruthy()
  expect(await recover()).toBe(0)
  client.lookup.mockResolvedValue(completed)
  await due()
  expect(await recover()).toBe(1)
  expect(await recover()).toBe(0)
  const settled = await read()
  expect(settled).toMatchObject({
    status: 'finalized',
    captureId: completed.captureId,
    reconcileOwner: null,
  })
  const audit = await payload.find({
    collection: 'course-activity',
    where: {
      entityType: { equals: 'payment' },
      entityId: { equals: String(settled.id) },
      action: { equals: 'payment.finalized' },
    },
  })
  expect(audit.docs).toMatchObject([
    { newValue: { registration: settled.registration, captureId: completed.captureId } },
  ])
  expect(client.capture).toHaveBeenCalledTimes(1)
  expect(
    (
      await payload.count({
        collection: 'course-registrations',
        where: { course: { equals: course.id } },
      })
    ).totalDocs,
  ).toBe(1)
}, 30000)

it('settles once across competing returns after archival and repricing, and reports actual paid cents', async () => {
  const { p, client, callback, read, completed, course } = await checkout()
  expect(await returnPayment(payload, p.pendingId!, 'wrong', client)).toBeNull()
  await Promise.all([callback(), callback()])
  expect((await callback())?.status).toBe('finalized')
  expect(client.capture).toHaveBeenCalledTimes(1)
  expect(client.capture).toHaveBeenCalledWith(p.orderId, p.captureRequestId)
  const payment = await read()
  expect(payment).toMatchObject({
    captureId: completed.captureId,
    capturedAmountCents: 3900,
    paidAt,
  })
  const { docs } = await payload.find({
    collection: 'course-registrations',
    where: { course: { equals: course.id } },
  })
  expect(docs).toMatchObject([
    {
      id: payment.registration,
      status: 'submitted',
      reservedRegistrationId: p.reservedRegistrationId,
      paymentPaidAt: paidAt,
      paymentCaptureId: completed.captureId,
    },
  ])
  for (const name of ['course-confirmations', 'course-email-outbox'] as const) {
    expect(
      (
        await payload.count({
          collection: name,
          where: { registration: { equals: payment.registration } },
        })
      ).totalDocs,
    ).toBe(1)
  }
  const user = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Reviewer',
      email: 'review@example.test',
      password: crypto.randomUUID(),
      roles: ['course-approver'],
    },
  })
  const csv = await registrationExport(
    await createLocalReq({ user }, payload),
    new URLSearchParams({ courseId: String(course.id) }),
  )
  expect(await csv.text()).toContain(
    ',paid,paypal,3900,EUR,' + paidAt + ',3900,EUR,"{""EUR"":3900}"',
  )
})

it.each([
  { currency: 'USD' },
  { amountCents: 1 },
  { customId: 'incorrect' },
  { orderId: 'different' },
  { additionalCaptures: ['other'] },
])('rejects mismatched provider order %o before charging', async (patch) => {
  const { client, callback, completed } = await checkout()
  client.lookup.mockResolvedValue({ ...completed, status: 'APPROVED', captureId: '', ...patch })
  expect((await callback())?.status).toBe('requires_review')
  expect(client.capture).not.toHaveBeenCalled()
})

it('preserves pending settlement across expiry and cancellation, then finalizes without browser cookies', async () => {
  const { callback, cancel, completed, client, read, recover, due } = await checkout()
  client.capture.mockResolvedValue({ ...completed, status: 'PENDING' })
  expect((await callback())?.status).toBe('settlement_pending')
  expect((await cancel())?.status).toBe('settlement_pending')
  client.lookup.mockResolvedValue(completed)
  await due()
  await recover()
  expect((await read()).status).toBe('finalized')
  expect(client.capture).toHaveBeenCalledTimes(1)
})

it('recovers remote success after a lost response and rolls back interrupted local finalization', async () => {
  const { callback, client, completed, read, recover, due, course } = await checkout()
  client.capture.mockRejectedValue(new Error('lost response'))
  expect((await callback())?.status).toBe('capture_started')
  expect((await callback())?.status).toBe('capture_started')
  client.lookup.mockResolvedValue(completed)
  await due()
  const db = payload.db.drizzle
  await db.run(
    sql`CREATE TRIGGER stop_confirmation BEFORE INSERT ON course_confirmations BEGIN SELECT RAISE(ABORT,'interrupted'); END`,
  )
  try {
    await expect(recover()).rejects.toThrow()
    expect((await read()).status).toBe('captured')
    expect(
      (
        await payload.count({
          collection: 'course-registrations',
          where: { course: { equals: course.id } },
        })
      ).totalDocs,
    ).toBe(0)
  } finally {
    await db.run(sql`DROP TRIGGER stop_confirmation`)
  }
  await due()
  await Promise.all([recover(), callback()])
  expect((await read()).status).toBe('finalized')
  expect(client.lookup).toHaveBeenCalledTimes(2)
  expect(client.capture).toHaveBeenCalledTimes(1)
})

it('releases only an untouched order and routes legacy ambiguity to review', async () => {
  const { cancel, callback, client, reservation } = await checkout()
  expect((await cancel())?.resolvedAt).toBeTruthy()
  await callback()
  expect(client.capture).not.toHaveBeenCalled()
  expect(
    (await payload.findByID({ collection: 'course-reservations', id: reservation.id })).fingerprint,
  ).not.toBe(reservation.fingerprint)
  const old = await checkout()
  await payload.update({
    collection,
    id: old.p.id,
    data: { expiresAt: past, captureStateVersion: null, captureRequestId: null },
  })
  await old.recover()
  expect((await old.read()).status).toBe('requires_review')
  expect(old.client.lookup).toHaveBeenCalledOnce()
  expect(old.client.capture).not.toHaveBeenCalled()
})

it('rejects cancellation during capture and stale failures after another owner succeeds', async () => {
  const { callback, cancel, client, completed, due, recover, read } = await checkout()
  client.capture.mockImplementationOnce(async () => {
    expect((await cancel())?.status).toBe('capture_started')
    await due()
    client.lookup.mockResolvedValue(completed)
    await recover()
    throw new Error('transport failed after settlement')
  })
  await callback()
  expect((await read()).status).toBe('finalized')
  expect(client.capture).toHaveBeenCalledOnce()
})

it('reuses the stored capture request only after lookup and within the original checkout window', async () => {
  const { client, p, callback, recover, read } = await checkout()
  client.capture.mockRejectedValueOnce(new Error('unknown'))
  await callback()
  await payload.update({ collection, id: p.id, data: { reconcileAfter: past } })
  await recover()
  expect(client.capture.mock.calls).toEqual([
    [p.orderId, p.captureRequestId],
    [p.orderId, p.captureRequestId],
  ])
  expect((await read()).status).toBe('finalized')
  const delayed = await checkout()
  delayed.client.lookup.mockImplementationOnce(async () => {
    await payload.update({ collection, id: delayed.p.id, data: { expiresAt: past } })
    return { ...delayed.completed, status: 'APPROVED', captureId: '' }
  })
  expect((await delayed.callback())?.status).toBe('requires_review')
  expect(delayed.client.capture).not.toHaveBeenCalled()
})

it('preserves both capture references when a later lookup disagrees', async () => {
  const { client, completed, callback, due, read, recover } = await checkout()
  client.capture.mockResolvedValue({ ...completed, status: 'PENDING' })
  await callback()
  client.lookup.mockResolvedValue({ ...completed, captureId: 'other' })
  await due()
  await recover()
  expect(await read()).toMatchObject({
    status: 'requires_review',
    captureId: completed.captureId,
    observation: { captureId: 'other' },
  })
})

it.each([true, false])(
  'checks existing registration identity on legacy resume (matching %s)',
  async (matching) => {
    const { client, completed, p, input, course, reservation, recover, read } = await checkout()
    const row = await payload.create({
      collection: 'course-registrations',
      data: {
        ...input,
        city: matching ? input.city : 'Elsewhere',
        course: course.id,
        reservation: reservation.id,
        reservedRegistrationId: p.reservedRegistrationId,
        status: 'submitted',
        submittedAt: paidAt,
        doubleOptInRequestedAt: paidAt,
        paymentStatus: 'paid',
        paymentPaidAt: paidAt,
        paymentProvider: 'paypal',
        paymentCurrency: ' eur ',
        paymentAmountCents: 3900,
        paymentCaptureId: completed.captureId,
      },
    })
    await payload.update({
      collection,
      id: p.id,
      data: {
        status: 'captured',
        captureStatus: 'COMPLETED',
        captureId: completed.captureId,
        capturedCurrency: 'EUR',
        capturedAmountCents: 3900,
        paidAt,
        reconcileAfter: past,
      },
    })
    client.lookup.mockResolvedValue(completed)
    await recover()
    expect((await read()).status).toBe(matching ? 'finalized' : 'requires_review')
    expect(client.capture).not.toHaveBeenCalled()
    expect(
      (
        await payload.count({
          collection: 'course-email-outbox',
          where: { registration: { equals: row.id } },
        })
      ).totalDocs,
    ).toBe(matching ? 1 : 0)
  },
)

it('bounds recovery at twenty and releases expired untouched orders without provider calls', async () => {
  const { course, client, due, recover, read } = await checkout()
  await due()
  const db = payload.db.drizzle
  await db.run(sql`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<20)
 INSERT INTO course_reservations (course_id,fingerprint) SELECT ${course.id},'abandoned-' || i FROM n`)
  await db.run(sql`INSERT INTO course_payments
 (course_id,reservation_id,reserved_registration_id,registration_input,provider,request_id,
 expected_amount_cents,expected_currency,status,revision,reconcile_after)
 SELECT course_id,id,fingerprint,'{}','paypal',fingerprint,100,'EUR','creating',1,${past}
 FROM course_reservations WHERE course_id=${course.id} AND fingerprint LIKE 'abandoned-%'`)
  expect(await recoverPayments(payload, new Date(), () => true, client)).toBe(0)
  expect(await recover()).toBe(20)
  expect(await recover()).toBe(1)
  expect(await recover()).toBe(0)
  expect((await read()).resolvedAt).toBeTruthy()
  expect(client.createOrder).not.toHaveBeenCalled()
  expect(client.lookup).not.toHaveBeenCalled()
  expect(client.capture).not.toHaveBeenCalled()
})

it('rejects imported callback identifiers before contacting PayPal', async () => {
  const { p, callback, cancel, client, due, recover, read } = await checkout()
  await payload.update({ collection, id: p.id, data: { sourceId: 'legacy', legacyId: 'order' } })
  expect(await callback()).toBeNull()
  expect(await cancel()).toBeNull()
  await due()
  await recover()
  expect((await read()).status).toBe('requires_review')
  expect(client.lookup).not.toHaveBeenCalled()
  expect(client.capture).not.toHaveBeenCalled()
})

it('previews and minimizes terminal input only, preserving late conflicts and repeat reconciliation', async () => {
  const { retirePaymentInput } = await import('@/lib/trustred/courses/payment-retention')
  const { recheckPayment } = await import('@/lib/trustred/courses/payments')
  const finalized = await checkout()
  const released = await checkout()
  const pending = await checkout()
  const disputed = await checkout()
  await finalized.callback()
  await released.cancel()
  await disputed.callback()
  await payload.create({
    collection: 'course-activity',
    data: {
      entityType: 'payment',
      entityId: String(disputed.p.id),
      action: 'payment.late_observation',
      occurredAt: new Date().toISOString(),
      newValue: { observation: { captureId: 'other-capture' } },
    },
  })
  for (const { p } of [finalized, released, pending, disputed])
    await payload.db.drizzle.run(
      sql`UPDATE course_payments SET updated_at=${past} WHERE id=${p.id}`,
    )
  const cutoff = '2021-01-01T00:00:00.000Z'
  expect(await retirePaymentInput(payload, cutoff)).toMatchObject({ eligible: 2, retired: 0 })
  expect((await finalized.read()).registrationInput).toMatchObject(finalized.input)
  expect(await retirePaymentInput(payload, cutoff, true)).toMatchObject({ retired: 2 })
  expect(await retirePaymentInput(payload, cutoff, true)).toMatchObject({ retired: 0 })
  for (const row of [finalized, released])
    expect((await row.read()).registrationInput).toEqual({ retired: true })
  for (const row of [pending, disputed])
    expect((await row.read()).registrationInput).toMatchObject(row.input)
  const admin = await payload.create({
    collection: 'users',
    context: { trustedUserProvisioning: true },
    data: {
      displayName: 'Test',
      email: 'retention@example.test',
      password: crypto.randomUUID(),
      roles: ['course-admin'],
    },
  })
  const before = await finalized.read()
  finalized.client.lookup.mockResolvedValue(finalized.completed)
  const result = await recheckPayment(
    await createLocalReq({ user: admin }, payload),
    before.id,
    before.revision,
    finalized.client,
  )
  expect(result).toMatchObject({
    registration: before.registration,
    status: 'finalized',
    captureId: before.captureId,
    capturedAmountCents: 3900,
  })
})

it('holds approved live orders for review without initiating a capture', async () => {
  const { p, callback, client } = await checkout()
  await payload.update({ collection, id: p.id, data: { paymentEnvironment: 'live' } })
  expect((await callback())?.status).toBe('requires_review')
  expect(client.lookup).toHaveBeenCalledOnce()
  expect(client.capture).not.toHaveBeenCalled()
})
