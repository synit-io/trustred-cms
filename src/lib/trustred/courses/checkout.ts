import { randomBytes, randomUUID } from 'node:crypto'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'
import type { Course, CourseSettings } from '@/payload-types'
import { validateRegistration } from './intake'
import { demoDatabase, isCourseDemo } from './demo'
import {
  payPalConfigured,
  payPalWritesAllowed,
  payPalCurrencySupported,
  payPalProvider,
  type PayPalProvider,
} from './paypal'
import { reserveParticipant, type RegistrationInput } from './registration'
import { withRegistrationTransaction } from './transaction'

type Pricing = Pick<Course, 'feeAmountCents' | 'feeCurrency'>
type Settings = Pick<CourseSettings, 'paymentsEnabled' | 'paymentEnvironment' | 'defaultCurrency'>

export function checkoutPrice(
  course: Pricing,
  settings: Settings,
  configured = payPalConfigured(settings.paymentEnvironment),
) {
  const amountCents = course.feeAmountCents
  const currency = course.feeCurrency || settings.defaultCurrency
  if (isCourseDemo()) {
    demoDatabase()
    if (settings.paymentEnvironment !== 'sandbox') return null
    configured = true
  }
  if (
    !payPalWritesAllowed(settings.paymentEnvironment) ||
    !configured ||
    !settings.paymentsEnabled ||
    !amountCents ||
    !Number.isSafeInteger(amountCents) ||
    amountCents < 1 ||
    !payPalCurrencySupported(currency)
  )
    return null
  return { amountCents, currency }
}

export async function startCheckout(
  req: PayloadRequest,
  courseId: number,
  input: RegistrationInput,
  quote: { amountCents: number; currency: string },
  provider?: Pick<PayPalProvider, 'createOrder'>,
) {
  // A nested invocation could send the order before the outer commit.
  if (isCourseDemo()) throw new APIError('PayPal ist im Demomodus deaktiviert.', 409)
  if (req.transactionID) throw new Error('Checkout owns its reservation transaction')
  const fields = validateRegistration(input)
  const { payment, title } = await withRegistrationTransaction(req, async (current) => {
    const { course, reservation, now } = await reserveParticipant(current, courseId, fields, 'paid')
    const settings = await current.payload.findGlobal({
      slug: 'course-settings',
      req: current,
      overrideAccess: true,
      select: { paymentsEnabled: true, paymentEnvironment: true, defaultCurrency: true },
    })
    const price = checkoutPrice(course, settings, provider ? true : undefined)
    if (!price || price.amountCents !== quote.amountCents || price.currency !== quote.currency)
      throw new APIError(
        'Der Kurspreis hat sich geändert oder die Zahlung ist nicht verfügbar.',
        409,
      )
    // The capture- prefix and pending ID together must fit the provider request ID.
    const pendingId = randomBytes(15).toString('hex')
    const payment = await current.payload.create({
      collection: 'course-payments',
      req: current,
      overrideAccess: true,
      depth: 0,
      data: {
        course: courseId,
        reservation: reservation.id,
        pendingId,
        captureRequestId: 'capture-' + pendingId,
        reservedRegistrationId: randomUUID(),
        registrationInput: fields,
        provider: 'paypal',
        paymentEnvironment: settings.paymentEnvironment,
        requestId: randomUUID(),
        status: 'creating',
        revision: 1,
        captureStateVersion: 1,
        expectedAmountCents: price.amountCents,
        expectedCurrency: price.currency,
        expiresAt: new Date(Date.parse(now) + 3600000).toISOString(),
        reconcileAfter: new Date(Date.parse(now) + 120000).toISOString(),
      },
    })
    return { payment, title: course.title }
  })
  // Never replay an interrupted create. The pending claim remains recoverable.
  const db = req.payload.db.drizzle
  const ownsReservation = sql`id=${payment.id} AND request_id=${payment.requestId} AND pending_id=${payment.pendingId}
    AND status='creating' AND revision=${payment.revision} AND reconcile_owner IS NULL AND order_id IS NULL`
  const [persisted] = await db.all(
    sql`SELECT id FROM course_payments WHERE ${ownsReservation} AND reconcile_after > ${new Date().toISOString()}`,
  )
  if (!persisted) throw new APIError('Die Reservierung ist nicht mehr verfügbar.', 409)
  const environment = payment.paymentEnvironment!
  const { orderId, approvalUrl } = await (provider ?? payPalProvider(environment)).createOrder({
    orderReference: payment.pendingId!,
    requestId: payment.requestId,
    amountCents: payment.expectedAmountCents,
    currency: payment.expectedCurrency,
    title,
  })
  const url = new URL(approvalUrl)
  const host = environment === 'live' ? 'paypal.com' : 'sandbox.paypal.com'
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId) ||
    !['https://' + host, 'https://www.' + host].includes(url.origin) ||
    url.searchParams.getAll('token').length !== 1 ||
    url.username ||
    url.password ||
    url.searchParams.get('token') !== orderId
  )
    throw new Error('Invalid PayPal approval')
  await withRegistrationTransaction(req, async (current) => {
    const options = { req: current, depth: 0, overrideAccess: true }
    const stored = await current.payload.findByID({
      collection: 'course-payments',
      id: payment.id,
      ...options,
    })
    if (
      stored.status !== 'creating' ||
      stored.requestId !== payment.requestId ||
      stored.pendingId !== payment.pendingId ||
      stored.orderId ||
      stored.revision !== payment.revision ||
      stored.reconcileOwner ||
      !(Date.parse(stored.expiresAt ?? '') > Date.now())
    )
      throw new APIError('Die Zahlung ist nicht mehr verfügbar.', 409)
    await current.payload.update({
      collection: 'course-payments',
      id: payment.id,
      ...options,
      data: {
        orderId,
        status: 'checkout_created',
        revision: stored.revision + 1,
        reconcileAfter: stored.expiresAt,
      },
    })
  })
  // A transaction-local update is not enough to send someone to PayPal.
  const [bound] = await db.all(sql`SELECT id FROM course_payments WHERE id=${payment.id}
    AND pending_id=${payment.pendingId} AND order_id=${orderId} AND status='checkout_created'
    AND revision=${payment.revision + 1} AND expires_at>${new Date().toISOString()}`)
  if (!bound) throw new APIError('Die Zahlung ist nicht mehr verfügbar.', 409)
  return url.href
}
