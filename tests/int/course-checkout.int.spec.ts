// @vitest-environment node
import { readyCourses, version } from '../helpers/readyCourses'
import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, getPayload, type Payload } from 'payload'
import { beforeAll, expect, it, vi, afterEach } from 'vitest'
import { startCheckout } from '@/lib/trustred/courses/checkout'
import { submitRegistration } from '@/lib/trustred/courses/registration'
import config from '@/payload.config'

let payload: Payload
const fields = {
  firstName: 'Marie',
  lastName: 'Muster',
  street: 'Straße',
  houseNumber: '1',
  city: 'Berlin',
  postalCode: '10115',
  email: 'Marie@example.test',
  disclosureVersion: version,
  consentAccepted: true,
}
const quote = { amountCents: 1200, currency: 'EUR' }
const approval = {
  orderId: 'ORDER',
  approvalUrl: 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER',
}
const request = () => createLocalReq({}, payload)

beforeAll(async () => {
  payload = await getPayload({ config: await config })
  await payload.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
  await readyCourses(payload)
  await payload.db.drizzle.run(sql`UPDATE course_settings SET mode='open',payments_enabled=1`)
})
afterEach(() => {
  vi.unstubAllEnvs()
})

async function course() {
  return (
    await payload.create({
      collection: 'courses',
      data: {
        title: 'Kurs',
        slug: crypto.randomUUID(),
        description: 'Test',
        location: 'Berlin',
        capacity: 1,
        startsAt: '2099-01-01T10:00:00Z',
        endsAt: '2099-01-01T11:00:00Z',
        pricingType: 'paid',
        feeAmountCents: 1200,
        feeCurrency: 'EUR',
        status: 'active',
        revision: 1,
      },
    })
  ).id
}
async function pending(id: number) {
  return (
    await payload.find({
      collection: 'course-payments',
      depth: 0,
      where: { course: { equals: id } },
    })
  ).docs
}

it('persists one claim before calling the provider, even under competing submissions', async () => {
  const id = await course()
  const createOrder = vi.fn(
    async ({ orderReference, requestId }: { orderReference: string; requestId: string }) => {
      const [payment] = await pending(id)
      expect(payment).toMatchObject({
        pendingId: orderReference,
        requestId,
        expectedAmountCents: 1200,
        expectedCurrency: 'EUR',
        captureRequestId: 'capture-' + orderReference,
        status: 'creating',
        registrationInput: { email: 'marie@example.test' },
        captureStateVersion: 1,
      })
      expect(Date.parse(payment.expiresAt!) - Date.now()).toBeGreaterThan(3590000)
      return approval
    },
  )
  const checkout = async () => startCheckout(await request(), id, fields, quote, { createOrder })
  const results = await Promise.allSettled([
    checkout(),
    checkout(),
    request().then((req) => submitRegistration(req, id, fields)),
  ])
  expect(results.filter((result) => result.status === 'fulfilled')).toEqual([
    { status: 'fulfilled', value: approval.approvalUrl },
  ])
  expect(createOrder).toHaveBeenCalledTimes(1)
  expect(await pending(id)).toMatchObject([
    { status: 'checkout_created', orderId: 'ORDER', revision: 2 },
  ])
  await payload.update({ collection: 'courses', id, data: { pricingType: 'free' } })
  await expect(submitRegistration(await request(), id, fields)).rejects.toMatchObject({
    status: 409,
  })
})

it('rejects stale pricing, disabled payments, closed intake and demo without leaving a claim', async () => {
  const id = await course()
  const createOrder = vi.fn(async () => approval)
  const checkout = async (amountCents = 1200) =>
    startCheckout(await request(), id, fields, { ...quote, amountCents }, { createOrder })
  await expect(checkout(1199)).rejects.toMatchObject({ status: 409 })
  await payload.db.drizzle.run(sql`UPDATE course_settings SET payments_enabled=0`)
  try {
    await expect(checkout()).rejects.toMatchObject({ status: 409 })
  } finally {
    await payload.db.drizzle.run(sql`UPDATE course_settings SET payments_enabled=1`)
  }
  vi.stubEnv('DEMO_MODE', 'true')
  await expect(checkout()).rejects.toMatchObject({ status: 409 })
  vi.stubEnv('DEMO_MODE', 'false')
  await payload.update({
    collection: 'courses',
    id,
    data: { registrationClosesAt: '2000-01-01T00:00:00Z' },
  })
  await expect(checkout()).rejects.toMatchObject({ status: 409 })
  expect(createOrder).not.toHaveBeenCalled()
  expect(
    (await payload.count({ collection: 'course-reservations', where: { course: { equals: id } } }))
      .totalDocs,
  ).toBe(0)
})
it('retains the claim on an interrupted order and prevents stale order writes', async () => {
  const id = await course()
  const createOrder = vi.fn(async () => {
    throw new Error('interrupted')
  })
  await expect(startCheckout(await request(), id, fields, quote, { createOrder })).rejects.toThrow(
    'interrupted',
  )
  await expect(
    startCheckout(await request(), id, fields, quote, { createOrder }),
  ).rejects.toMatchObject({ status: 409 })
  expect(createOrder).toHaveBeenCalledTimes(1)
  expect(await pending(id)).toMatchObject([
    { status: 'creating', reconcileAfter: expect.any(String) },
  ])
  const stale = await course()
  await expect(
    startCheckout(await request(), stale, fields, quote, {
      createOrder: async () => {
        const [payment] = await pending(stale)
        await payload.update({
          collection: 'course-payments',
          id: payment.id,
          data: { revision: 2, status: 'requires_review' },
        })
        return approval
      },
    }),
  ).rejects.toMatchObject({ status: 409 })
  expect(await pending(stale)).toMatchObject([{ status: 'requires_review' }])
})

it('requires durable ownership before calling the provider', async () => {
  const id = await course()
  const db = payload.db.drizzle
  const createOrder = vi.fn(async () => approval)
  await db.run(
    sql`CREATE TRIGGER stale_checkout AFTER INSERT ON course_payments BEGIN UPDATE course_payments SET revision=revision+1,status='requires_review' WHERE id=NEW.id; END`,
  )
  try {
    await expect(
      startCheckout(await request(), id, fields, quote, { createOrder }),
    ).rejects.toMatchObject({ status: 409 })
    expect(createOrder).not.toHaveBeenCalled()
  } finally {
    await db.run(sql`DROP TRIGGER stale_checkout`)
  }
})

it('rejects approval redirects with the wrong host, environment, order or multiple tokens', async () => {
  for (const approvalUrl of [
    'https://outside.test/?token=ORDER',
    'https://paypal.com/?token=ORDER',
    'https://www.sandbox.paypal.com/?token=OTHER',
    approval.approvalUrl + '&token=ORDER',
  ]) {
    const id = await course()
    await expect(
      startCheckout(await request(), id, fields, quote, {
        createOrder: async () => ({ ...approval, approvalUrl }),
      }),
    ).rejects.toThrow('Invalid PayPal approval')
    expect(await pending(id)).toMatchObject([{ status: 'creating' }])
  }
})

it('withholds approval when the stored order binding is missing', async () => {
  const id = await course()
  const db = payload.db.drizzle
  await db.run(
    sql`CREATE TRIGGER lost_binding AFTER UPDATE OF order_id ON course_payments WHEN NEW.order_id IS NOT NULL BEGIN UPDATE course_payments SET order_id=NULL WHERE id=NEW.id; END`,
  )
  try {
    await expect(
      startCheckout(await request(), id, fields, quote, {
        createOrder: async () => ({
          orderId: 'OTHER',
          approvalUrl: 'https://sandbox.paypal.com/checkoutnow?token=OTHER',
        }),
      }),
    ).rejects.toMatchObject({ status: 409 })
  } finally {
    await db.run(sql`DROP TRIGGER lost_binding`)
  }
})

it.each(['VOIDED', 'COMPLETED', 'APPROVED'])(
  'investigates lost create responses with provider evidence %s',
  async (status) => {
    const { investigateOrder, recoverPayments } = await import('@/lib/trustred/courses/payments')
    const { reviewPayment } = await import('@/lib/trustred/courses/payment-review')
    const user = await payload.create({
      collection: 'users',
      context: { trustedUserProvisioning: true },
      data: {
        displayName: 'Test',
        email: status + '@example.test',
        password: crypto.randomUUID(),
        roles: ['course-admin'],
      },
    })
    const admin = await createLocalReq({ user }, payload)
    const id = await course()
    const failed = {
      createOrder: async () => {
        throw new Error('lost')
      },
    }
    await expect(startCheckout(await request(), id, fields, quote, failed)).rejects.toThrow('lost')
    await recoverPayments(payload, new Date(Date.now() + 180000))
    const [p] = await pending(id)
    await reviewPayment(admin, p.id, p.revision, 'assign')
    const orderId = 'order-' + status
    const lookup = vi.fn(async () => ({
      orderId,
      customId: p.pendingId!,
      ...quote,
      captureId: status === 'COMPLETED' ? 'capture-1' : '',
      status,
      voidedWithoutCapture: status === 'VOIDED',
    }))
    const investigate = (req: typeof admin, order = orderId) =>
      investigateOrder(req, p.id, p.revision + 1, order, 'report 1', { lookup })
    await expect(investigate(await request())).rejects.toMatchObject({ status: 403 })
    expect(lookup).not.toHaveBeenCalled()
    await expect(investigate(admin, 'wrong')).rejects.toMatchObject({ status: 409 })
    const results = await Promise.allSettled([
      investigate(admin),
      investigate(await createLocalReq({ user }, payload)),
    ])
    expect(results.filter((x) => x.status === 'fulfilled')).toHaveLength(1)
    const [updated] = await pending(id)
    expect(updated.orderId).toBe(orderId)
    expect(updated.status).toBe(status === 'COMPLETED' ? 'finalized' : 'requires_review')
    expect(Boolean(updated.resolvedAt)).toBe(status === 'VOIDED')
    await expect(startCheckout(await request(), id, fields, quote, failed)).rejects.toThrow(
      status === 'VOIDED' ? 'lost' : undefined,
    )
    expect(await pending(id)).toHaveLength(status === 'VOIDED' ? 2 : 1)
  },
)

it('rejects live settings and stale live checkout before contacting a provider', async () => {
  const id = await course()
  const createOrder = vi.fn(async () => approval)
  await expect(
    payload.updateGlobal({
      slug: 'course-settings',
      data: { paymentsEnabled: true, paymentEnvironment: 'live' },
    }),
  ).rejects.toThrow('Live-Zahlungen')
  await payload.db.drizzle.run(sql`UPDATE course_settings SET payment_environment='live'`)
  try {
    await expect(
      startCheckout(await request(), id, fields, quote, { createOrder }),
    ).rejects.toMatchObject({ status: 409 })
    expect(createOrder).not.toHaveBeenCalled()
    expect(await pending(id)).toEqual([])
  } finally {
    await payload.db.drizzle.run(sql`UPDATE course_settings SET payment_environment='sandbox'`)
  }
})
