// @vitest-environment node
import { readyCourses, version } from '../helpers/readyCourses'
import { sql } from '@payloadcms/db-sqlite'
import { getPayload, type Payload } from 'payload'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'

import { POST } from '@/app/(frontend)/kurse/aktion/[action]/route'
import { GET, HEAD } from '@/app/(frontend)/kurse/paypal/[action]/route'
import { payPalProvider, payPalCurrencySupported } from '@/lib/trustred/courses/paypal'
import config from '@/payload.config'

let cms: Payload
vi.mock('@/lib/trustred/cms', () => ({ getPayloadClient: () => cms }))
const origin = 'http://localhost:3000'
const api = 'https://api-m.sandbox.paypal.com'
const options = (action: string) => ({ params: Promise.resolve({ action }) })
const callback = (url: string, action = 'return') => GET(new Request(url), options(action))
beforeAll(async () => {
  cms = await getPayload({ config: await config })
  await cms.updateGlobal({ slug: 'course-settings', data: { mode: 'paused' } })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

function fixture() {
  vi.stubEnv('PAYPAL_SANDBOX_CLIENT_ID', 'fixture')
  vi.stubEnv('PAYPAL_SANDBOX_CLIENT_SECRET', 'fixture')
  const calls = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', calls)
  return calls
}
const token = () => Response.json({ access_token: 'fixture' })
const amount = { currency_code: 'EUR', value: '19.05' }

it('binds real route handlers to the original order, reconciles without cookies after pausing and never captures twice', async () => {
  const calls = fixture()
  const course = await cms.create({
    collection: 'courses',
    data: {
      revision: 1,
      title: 'Test',
      slug: 'test',
      description: 'Test',
      location: 'Berlin',
      capacity: 1,
      startsAt: '2099-01-01T10:00:00Z',
      endsAt: '2099-01-01T15:00:00Z',
      pricingType: 'paid',
      feeAmountCents: 1905,
      feeCurrency: 'EUR',
      status: 'active',
    },
  })
  await readyCourses(cms)
  await cms.db.drizzle.run(sql`UPDATE course_settings SET mode='open',payments_enabled=1`)
  const approval = 'https://www.sandbox.paypal.com/checkoutnow?token=ORDER'
  calls
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(
      Response.json({ id: 'ORDER', links: [{ rel: 'payer-action', href: approval }] }),
    )
  const create = () =>
    POST(
      new Request(origin + '/kurse/aktion/paypal', {
        method: 'POST',
        headers: { origin },
        body: new URLSearchParams({
          courseId: String(course.id),
          email: 'test@example.test',
          firstName: 'Test',
          lastName: 'User',
          street: 'Street',
          houseNumber: '1',
          postalCode: '10115',
          city: 'Berlin',
          disclosureVersion: version,
          consentAccepted: 'on',
          amountCents: '1905',
          currency: 'EUR',
        }),
      }),
      options('paypal'),
    )
  const results = await Promise.all([create(), create()])
  expect(results.map((r) => r.status).sort()).toEqual([303, 409])
  expect(results.find((r) => r.status === 303)?.headers.get('location')).toBe(approval)
  const createKey = new Headers(calls.mock.calls[1][1]?.headers).get('PayPal-Request-Id')
  expect(createKey).toBeTruthy()
  const payment = await cms.find({ collection: 'course-payments', depth: 0 })
  expect(payment.docs).toMatchObject([{ requestId: createKey, orderId: 'ORDER' }])
  const order = JSON.parse(String(calls.mock.calls[1][1]?.body))
  const state = order.purchase_units[0].custom_id
  expect(order.purchase_units).toEqual([{ custom_id: state, description: 'Test', amount }])
  const { return_url, cancel_url } = order.payment_source.paypal.experience_context
  expect(return_url).toBe(origin + '/kurse/paypal/return?state=' + state)
  expect(cancel_url).toBe(origin + '/kurse/paypal/cancel?state=' + state)
  expect(HEAD().status).toBe(405)
  expect((await callback(return_url + '&token=OTHER')).status).toBe(400)
  expect((await callback(return_url + '&token=ORDER&state=second')).status).toBe(400)
  expect((await callback(cancel_url + '&token=OTHER', 'cancel')).status).toBe(400)
  expect(calls).toHaveBeenCalledTimes(2)
  await cms.db.drizzle.run(
    sql`UPDATE course_settings SET mode='paused',payments_enabled=0,payment_environment='live'`,
  )
  const unit = { custom_id: state, amount }
  const capture = {
    id: 'CAPTURE',
    status: 'COMPLETED',
    amount,
    create_time: '2026-03-01T00:00:00Z',
  }
  calls
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(
      Response.json({ id: 'ORDER', status: 'APPROVED', purchase_units: [unit] }),
    )
  calls.mockResolvedValueOnce(token()).mockResolvedValueOnce(
    Response.json({
      id: 'ORDER',
      status: 'COMPLETED',
      purchase_units: [{ ...unit, payments: { captures: [capture] } }],
    }),
  )
  const url = return_url + '&token=ORDER'
  const response = await callback(url)
  expect(response.status).toBe(303)
  expect(response.headers.get('location')).toBe(origin + '/kurse/zahlung/erfolg')
  expect(response.headers.get('set-cookie')).toContain('HttpOnly')
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.text()).not.toContain(state)
  expect((await callback(url)).status).toBe(303)
  expect(calls).toHaveBeenCalledTimes(6)
  expect(calls.mock.calls.every(([url]) => String(url).startsWith(api + '/'))).toBe(true)
  expect(calls.mock.calls[5][0]).toBe(api + '/v2/checkout/orders/ORDER/capture')
  expect(new Headers(calls.mock.calls[5][1]?.headers).get('PayPal-Request-Id')).toBe(
    'capture-' + state,
  )
  const { docs } = await cms.find({ collection: 'course-registrations', depth: 0 })
  expect(docs).toMatchObject([
    {
      status: 'submitted',
      paymentAmountCents: 1905,
      paymentCaptureId: 'CAPTURE',
      paymentPaidAt: '2026-03-01T00:00:00.000Z',
    },
  ])
  expect((await cms.count({ collection: 'course-email-outbox' })).totalDocs).toBe(1)

  // A paused switch must still let a paid participant replace and consume
  // a confirmation link without a login or another provider operation.
  const submit = (action: 'resend' | 'confirm', fields: Record<string, string>) =>
    POST(
      new Request(origin + '/kurse/aktion/' + action, {
        method: 'POST',
        headers: { origin },
        body: new URLSearchParams(fields),
      }),
      options(action),
    )
  async function currentToken() {
    const { docs: messages } = await cms.find({
      collection: 'course-email-outbox',
      depth: 0,
      where: {
        registration: { equals: docs[0].id },
        status: { equals: 'queued' },
        templateKey: { equals: 'double_opt_in_confirmation' },
      },
    })
    expect(messages).toHaveLength(1)
    const link = messages[0].text?.trim().split('\n').at(-1)
    if (!link?.startsWith(origin + '/kurse/bestaetigen#')) throw new Error('Missing local link')
    return new URL(link).hash.slice(1)
  }
  const first = await currentToken()
  await cms.db.drizzle.run(
    sql`UPDATE course_registrations SET double_opt_in_requested_at='2020-01-01T00:00:00.000Z' WHERE id=${docs[0].id}`,
  )
  expect(
    (await submit('resend', { courseId: String(course.id), email: 'test@example.test' })).status,
  ).toBe(200)
  const replacement = await currentToken()
  expect((await submit('confirm', { token: first })).status).toBe(400)
  expect((await submit('confirm', { token: replacement })).status).toBe(200)
  expect((await submit('confirm', { token: replacement })).status).toBe(400)
  expect(
    await cms.findByID({ collection: 'course-registrations', id: docs[0].id, depth: 0 }),
  ).toMatchObject({
    status: 'pending_review',
    paymentStatus: 'paid',
    paymentCaptureId: 'CAPTURE',
    paymentAmountCents: 1905,
    paymentCurrency: 'EUR',
    doubleOptInConfirmedAt: expect.any(String),
  })
  expect(calls).toHaveBeenCalledTimes(6)
})

it('rejects unsupported amounts and preserves conflicting provider evidence', async () => {
  const calls = fixture()
  expect(payPalCurrencySupported('JPY')).toBe(false)
  expect(payPalCurrencySupported('XYZ')).toBe(false)
  const client = payPalProvider('sandbox')
  await expect(client.lookup('../orders')).rejects.toThrow()
  expect(calls).not.toHaveBeenCalled()
  calls.mockResolvedValueOnce(token()).mockResolvedValueOnce(
    Response.json({
      id: 'OTHER',
      status: 'COMPLETED',
      purchase_units: [
        {
          custom_id: 'p',
          amount,
          payments: {
            captures: [{ id: 'one', amount: { ...amount, value: '1.999' } }, { id: 'two' }],
          },
        },
      ],
    }),
  )
  expect(await client.lookup('ORDER')).toMatchObject({
    orderId: 'OTHER',
    captureId: 'one',
    additionalCaptures: ['two'],
    status: '',
    amountCents: 0,
  })
  vi.stubEnv('DEMO_MODE', 'true')
  await expect(client.lookup('ORDER')).rejects.toThrow()
  expect(calls).toHaveBeenCalledTimes(2)
})

it('requires a voided order without capture or contradictory settlement data', async () => {
  const calls = fixture()
  const client = payPalProvider('sandbox')
  for (const [payments, eligible] of [
    [undefined, true],
    [{ captures: [] }, true],
    [null, false],
    [{ captures: null }, false],
    [{ refunds: [{}] }, false],
    [{ captures: [{ id: 'one', amount, status: 'VOIDED' }] }, false],
  ] as const) {
    calls.mockResolvedValueOnce(token()).mockResolvedValueOnce(
      Response.json({
        id: 'ORDER',
        status: 'VOIDED',
        purchase_units: [{ custom_id: 'p', amount, payments }],
      }),
    )
    expect(Boolean((await client.lookup('ORDER')).voidedWithoutCapture)).toBe(eligible)
  }
})

it('blocks live writes even with credentials but permits lookup for reconciliation', async () => {
  const calls = fixture()
  vi.stubEnv('TRUSTRED_PUBLIC_ORIGIN', 'https://example.test')
  vi.stubEnv('PAYPAL_LIVE_CLIENT_ID', 'fixture')
  vi.stubEnv('PAYPAL_LIVE_CLIENT_SECRET', 'fixture')
  const client = payPalProvider('live')
  await expect(
    client.createOrder({
      amountCents: 1905,
      currency: 'EUR',
      orderReference: 'test',
      requestId: 'test',
      title: 'Test',
    }),
  ).rejects.toThrow()
  await expect(client.capture('ORDER', 'test')).rejects.toThrow()
  expect(calls).not.toHaveBeenCalled()
  calls
    .mockResolvedValueOnce(token())
    .mockResolvedValueOnce(Response.json({ id: 'ORDER', status: 'APPROVED' }))
  expect((await client.lookup('ORDER')).orderId).toBe('ORDER')
  expect(calls).toHaveBeenCalledTimes(2)
  expect(calls.mock.calls[1][1]?.method).toBe('GET')
})
