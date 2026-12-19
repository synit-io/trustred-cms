import { randomUUID } from 'node:crypto'
import { APIError, createLocalReq, type Payload, type PayloadRequest, type Where } from 'payload'
import type { CoursePayment as Payment } from '@/payload-types'
import {
  payPalProvider,
  payPalWritesAllowed,
  type PayPalObservation as Observation,
  type PayPalProvider,
} from './paypal'
import { sql } from '@payloadcms/db-sqlite'
import { paymentCaseDb, lateCaptures } from './payment-cases'
import {
  withCourseTransaction,
  withRegistrationTransaction,
  withReviewTransaction,
} from './transaction'
import { validateRegistration } from './intake'
import {
  registrationFingerprint,
  recordRegistrationActivity,
  type RegistrationInput,
} from './registration'
import { issueConfirmation } from './confirmation-mail'

const collection = 'course-payments'
const options = (req: PayloadRequest) => ({ req, overrideAccess: true, depth: 0 })
const unavailable = () => new APIError('Zahlung nicht verfügbar.', 409)
const delay = () => new Date(Date.now() + 60_000).toISOString()
const terminal = [
  'DECLINED',
  'DENIED',
  'FAILED',
  'REFUNDED',
  'REVERSED',
  'PARTIALLY_REFUNDED',
  'VOIDED',
]

async function read(req: PayloadRequest, id: number) {
  return req.payload.findByID({ collection, id, ...options(req) })
}

async function change(req: PayloadRequest, p: Payment, data: Partial<Payment>) {
  return req.payload.update({
    collection,
    id: p.id,
    ...options(req),
    data: { ...data, revision: p.revision + 1 },
  })
}

async function audit(
  req: PayloadRequest,
  p: Payment,
  action: string,
  details: Record<string, unknown> = {},
) {
  await req.payload.create({
    ...options(req),
    collection: 'course-activity',
    data: {
      entityType: 'payment',
      entityId: String(p.id),
      actor: req.user?.id,
      action: 'payment.' + action,
      occurredAt: new Date().toISOString(),
      newValue: { status: p.status, revision: p.revision, ...details },
    },
  })
}

const release = { reconcileAfter: null, reconcileOwner: null }
async function review(
  req: PayloadRequest,
  p: Payment,
  reason: string,
  data: Partial<Payment> = {},
) {
  const row = await change(req, p, {
    ...data,
    ...release,
    status: 'requires_review',
    reviewReason: reason,
    resolvedAt: null,
  })
  await audit(req, row, 'requires_review', { reason })
  return row
}

type Action = 'return' | 'cancel' | 'recover' | 'recheck'
type Claim = { payment: Payment; work: boolean }

async function claim(req: PayloadRequest, p: Payment, action: Action, now: number): Promise<Claim> {
  const idle = (payment: Payment) => ({ payment, work: false })
  if (action === 'recheck') {
    if (!['requires_review', 'finalized'].includes(p.status) || p.resolvedAt || !p.orderId)
      throw unavailable()
    if (p.reconcileOwner && Date.parse(p.reconcileAfter ?? '') > now) throw unavailable()
    await audit(req, p, 'recheck')
  } else {
    if (p.status === 'finalized' || p.status === 'requires_review') return idle(p)
    if (p.sourceId || p.legacyId)
      return idle(await review(req, p, 'Importierte Zahlung manuell prüfen.'))
    if (action === 'cancel' && p.status !== 'checkout_created') return idle(p)
    if (p.status === 'creating') {
      if (action !== 'recover' || Date.parse(p.reconcileAfter ?? '') > now) return idle(p)
      return idle(await review(req, p, 'Bestellerstellung unterbrochen.'))
    }
    if (p.status === 'checkout_created') {
      const expiry = Date.parse(p.expiresAt ?? '')
      if (!Number.isFinite(expiry)) return idle(await review(req, p, 'Ablaufzeit fehlt.'))
      if (action === 'recover' && expiry > now) return idle(p)
      if (p.captureStateVersion === 1 && (action === 'cancel' || expiry <= now)) {
        if (
          p.captureId ||
          p.registration ||
          p.captureStatus ||
          p.capturedAmountCents != null ||
          p.capturedCurrency ||
          p.observation ||
          p.reconcileOwner ||
          p.paidAt ||
          !p.orderId
        )
          return idle(await review(req, p, 'Unklarer Zahlungsstand.'))
        const reservation = Number(p.reservation)
        const linked = await req.payload.count({
          ...options(req),
          collection: 'course-registrations',
          where: { reservation: { equals: reservation } },
        })
        if (linked.totalDocs) return idle(await review(req, p, 'Bereits verknüpfte Anmeldung.'))
        // Retain order and audit for reconciliation. Only release the uniqueness claim.
        await req.payload.update({
          ...options(req),
          collection: 'course-reservations',
          id: reservation,
          data: { fingerprint: 'released:' + p.id },
        })
        const reason = action === 'cancel' ? 'Zahlung abgebrochen.' : 'Zahlung abgelaufen.'
        const closed = await change(req, p, {
          ...release,
          status: 'requires_review',
          resolvedAt: new Date().toISOString(),
          reviewReason: reason,
          resolution: reason,
        })
        await audit(req, closed, action === 'cancel' ? 'cancelled' : 'expired')
        return idle(closed)
      }
    } else if (Date.parse(p.reconcileAfter ?? '') > now) return idle(p)
  }
  if (!p.pendingId || !p.orderId || !p.paymentEnvironment || p.provider !== 'paypal')
    return idle(await review(req, p, 'Bestellreferenz oder Zahlungsumgebung fehlt.'))
  const payment = await change(req, p, {
    status: p.status === 'checkout_created' ? 'capture_started' : p.status,
    reconcileOwner: randomUUID(),
    reconcileAfter: delay(),
    lastError: null,
  })
  return { payment, work: true }
}

function matches(p: Payment, o: Observation) {
  return (
    o.orderId === p.orderId &&
    o.customId === p.pendingId &&
    o.currency === p.expectedCurrency &&
    o.amountCents === p.expectedAmountCents &&
    Number.isSafeInteger(o.amountCents) &&
    !o.additionalCaptures?.length
  )
}

function owns(p: Payment, claimed: Payment) {
  return (
    p.revision === claimed.revision &&
    p.reconcileOwner === claimed.reconcileOwner &&
    !!p.reconcileOwner
  )
}

async function observe(req: PayloadRequest, claimed: Payment, o: Observation) {
  const p = await read(req, claimed.id)
  if (!owns(p, claimed)) {
    if ((o.captureId && o.captureId !== p.captureId) || o.additionalCaptures?.length)
      await audit(req, p, 'late_observation', { observation: o })
    return p
  }
  // A subsequent lookup must not erase a conflicting capture from review.
  const previous = p.observation
  if (previous && typeof previous === 'object' && !Array.isArray(previous)) {
    const ids = new Set(o.additionalCaptures)
    if (
      typeof previous.captureId === 'string' &&
      previous.captureId &&
      previous.captureId !== o.captureId
    )
      ids.add(previous.captureId)
    if (Array.isArray(previous.additionalCaptures)) {
      for (const id of previous.additionalCaptures) if (typeof id === 'string') ids.add(id)
    }
    if (ids.size) o = { ...o, additionalCaptures: [...ids] }
  }
  const data = { lastError: null, lastLookupAt: new Date().toISOString(), observation: { ...o } }
  await audit(req, p, 'observed', { observation: data.observation })
  if (
    !matches(p, o) ||
    !o.captureId?.trim() ||
    !o.status?.trim() ||
    (p.captureId && p.captureId !== o.captureId)
  ) {
    return review(req, p, 'Unklare oder abweichende Zahlungsreferenz.', data)
  }
  const duplicate = await req.payload.count({
    ...options(req),
    collection,
    where: {
      provider: { equals: 'paypal' },
      captureId: { equals: o.captureId },
      id: { not_equals: p.id },
    },
  })
  if (duplicate.totalDocs)
    return review(req, p, 'Zahlung bereits einer anderen Bestellung zugeordnet.', data)
  const observed = {
    ...data,
    captureStatus: o.status,
    captureId: o.captureId,
    capturedCurrency: o.currency,
    capturedAmountCents: o.amountCents,
  }
  if (terminal.includes(o.status)) return review(req, p, 'PayPal-Status: ' + o.status, observed)
  if (o.status !== 'COMPLETED') {
    if (
      p.registration ||
      p.status === 'requires_review' ||
      p.status === 'finalized' ||
      p.status === 'captured'
    )
      return review(req, p, 'PayPal-Status: ' + o.status, observed)
    return change(req, p, {
      ...observed,
      status: 'settlement_pending',
      reconcileOwner: null,
      reconcileAfter: delay(),
    })
  }
  if (o.paidAt && !Number.isFinite(Date.parse(o.paidAt)))
    return review(req, p, 'Ungültiger Zahlungszeitpunkt.', observed)
  return change(req, p, {
    ...observed,
    status: 'captured',
    paidAt: p.paidAt ?? o.paidAt ?? new Date().toISOString(),
    reviewReason: null,
  })
}

// No eligibility checks after capture. All local effects share this transaction,
// so an outbox failure leaves the previously persisted capture recoverable.
async function finalize(req: PayloadRequest, claimed: Payment) {
  const p = await read(req, claimed.id)
  if (!owns(p, claimed) || p.status !== 'captured') return p
  if (
    !p.observation ||
    typeof p.observation !== 'object' ||
    Array.isArray(p.observation) ||
    p.observation.orderId !== p.orderId ||
    p.observation.customId !== p.pendingId ||
    p.observation.captureId !== p.captureId ||
    p.observation.status !== 'COMPLETED' ||
    p.observation.amountCents !== p.expectedAmountCents ||
    p.observation.currency !== p.expectedCurrency ||
    (Array.isArray(p.observation.additionalCaptures) &&
      p.observation.additionalCaptures.length > 0) ||
    !p.captureId ||
    p.captureStatus !== 'COMPLETED' ||
    !p.paidAt ||
    p.expectedAmountCents !== p.capturedAmountCents ||
    p.expectedCurrency !== p.capturedCurrency
  )
    return review(req, p, 'Unvollständige Zahlungsdaten.')
  const courseId = Number(p.course)
  const reservation = await req.payload.findByID({
    ...options(req),
    collection: 'course-reservations',
    id: Number(p.reservation),
  })
  let input: RegistrationInput
  try {
    const retired =
      p.registrationInput &&
      typeof p.registrationInput === 'object' &&
      'retired' in p.registrationInput &&
      p.registrationInput.retired === true
    if (retired && !p.registration) return review(req, p, 'Anmeldung fehlt.')
    const original = retired
      ? await req.payload.findByID({
          ...options(req),
          collection: 'course-registrations',
          id: Number(p.registration),
          disableErrors: true,
        })
      : p.registrationInput
    input = validateRegistration(original as unknown as RegistrationInput)
  } catch {
    return review(req, p, 'Fehlerhafte Anmeldedaten.')
  }
  if (
    reservation.course !== courseId ||
    registrationFingerprint(courseId, input) !== reservation.fingerprint
  )
    return review(req, p, 'Abweichende Reservierung.')
  const { docs } = await req.payload.find({
    ...options(req),
    collection: 'course-registrations',
    limit: 2,
    where: {
      or: [
        { reservation: { equals: reservation.id } },
        { reservedRegistrationId: { equals: p.reservedRegistrationId } },
        { paymentCaptureId: { equals: p.captureId }, paymentProvider: { equals: 'paypal' } },
        ...(p.registration ? [{ id: { equals: Number(p.registration) } }] : []),
      ],
    },
  })
  let row = docs[0]
  if (
    docs.length > 1 ||
    (p.registration && row?.id !== p.registration) ||
    (row &&
      (row.course !== courseId ||
        row.reservation !== reservation.id ||
        (row.reservedRegistrationId ?? row.legacyId) !== p.reservedRegistrationId ||
        !row.consentAccepted ||
        registrationFingerprint(courseId, row) !== reservation.fingerprint ||
        row.paymentStatus !== 'paid' ||
        row.paymentProvider !== 'paypal' ||
        row.paymentCaptureId !== p.captureId ||
        row.paymentCurrency?.trim().toUpperCase() !== p.capturedCurrency ||
        row.paymentAmountCents !== p.capturedAmountCents ||
        Date.parse(row.paymentPaidAt ?? '') !== Date.parse(p.paidAt)))
  )
    return review(req, p, 'Anmeldung und Zahlung stimmen nicht überein.')
  const now = new Date().toISOString()
  if (!row) {
    row = await req.payload.create({
      ...options(req),
      collection: 'course-registrations',
      data: {
        ...input,
        course: courseId,
        reservation: reservation.id,
        reservedRegistrationId: p.reservedRegistrationId,
        status: 'submitted',
        submittedAt: now,
        doubleOptInRequestedAt: now,
        paymentStatus: 'paid',
        paymentProvider: 'paypal',
        paymentCaptureId: p.captureId,
        paymentCurrency: p.capturedCurrency,
        paymentAmountCents: p.capturedAmountCents,
        paymentPaidAt: p.paidAt,
      },
    })
  }
  if (row.status === 'submitted' && !row.doubleOptInConfirmedAt) {
    const links = await req.payload.count({
      ...options(req),
      collection: 'course-confirmations',
      where: { registration: { equals: row.id } },
    })
    if (!links.totalDocs) {
      const course = await req.payload.findByID({
        ...options(req),
        collection: 'courses',
        id: courseId,
      })
      await issueConfirmation(req, course, row, now)
      await recordRegistrationActivity(req, row, 'double_opt_in_requested', now)
    }
  }
  const finalized = await change(req, p, { ...release, status: 'finalized', registration: row.id })
  await audit(req, finalized, 'finalized', { registration: row.id, captureId: p.captureId })
  return finalized
}

async function execute(payload: Payload, result: Claim, action: Action, provider?: PayPalProvider) {
  const { payment: p, work } = result
  const persisted = async () => read(await createLocalReq({}, payload), p.id)
  if (!work) return persisted()
  const transaction = async (work: (req: PayloadRequest) => Promise<Payment>) => {
    await withRegistrationTransaction(await createLocalReq({}, payload), work)
    return persisted()
  }
  // Imported captures may lack a locally verified order and custom ID. In that case
  // fetch the existing order again. Captured records can never initiate capture.
  if (p.status === 'captured' && p.observation) {
    return transaction((req) => finalize(req, p))
  }
  // Re-read durable ownership outside the transaction before any provider I/O.
  const current = await persisted()
  if (!owns(current, p)) return current
  let observed: Observation
  try {
    const client = provider ?? payPalProvider(p.paymentEnvironment!)
    const order = p.orderId!
    observed = await client.lookup(order)
    if (
      payPalWritesAllowed(p.paymentEnvironment) &&
      action !== 'recheck' &&
      p.status === 'capture_started' &&
      !p.captureId &&
      !p.paidAt &&
      !observed.captureId &&
      observed.status === 'APPROVED' &&
      matches(p, observed) &&
      p.captureStateVersion === 1 &&
      p.captureRequestId
    ) {
      const fresh = await persisted()
      if (!owns(fresh, p) || Date.parse(fresh.reconcileAfter!) <= Date.now()) return fresh
      // A lookup can span the expiry boundary. Keep looking up uncertain
      // payments after expiry, but never start a fresh capture then.
      if (Date.parse(fresh.expiresAt ?? '') > Date.now()) {
        observed = await client.capture(order, p.captureRequestId)
      }
    }
  } catch {
    return transaction(async (req) => {
      const fresh = await read(req, p.id)
      if (!owns(fresh, p)) return fresh
      return change(req, p, {
        lastLookupAt: new Date().toISOString(),
        reconcileOwner: null,
        reconcileAfter: action === 'recheck' ? null : delay(),
        lastError: 'provider_unavailable',
      })
    })
  }
  const saved = await transaction((req) => observe(req, p, observed))
  if (saved.status !== 'captured' || saved.reconcileOwner !== p.reconcileOwner) return saved
  return transaction((req) => finalize(req, saved))
}

async function callback(
  payload: Payload,
  pendingId: string,
  orderId: string,
  action: 'return' | 'cancel',
  provider?: PayPalProvider,
) {
  if (!pendingId || !orderId) return null
  const result = await withRegistrationTransaction(
    await createLocalReq({}, payload),
    async (req) => {
      const {
        docs: [p],
      } = await payload.find({
        ...options(req),
        collection,
        limit: 1,
        where: { pendingId: { equals: pendingId } },
      })
      if (!p || p.sourceId || p.legacyId || p.pendingId !== pendingId || p.orderId !== orderId)
        return null
      return claim(req, p, action, Date.now())
    },
  )
  return result ? execute(payload, result, action, provider) : null
}

export function returnPayment(
  payload: Payload,
  pendingId: string,
  orderId: string,
  provider?: PayPalProvider,
) {
  return callback(payload, pendingId, orderId, 'return', provider)
}
export function cancelPayment(
  payload: Payload,
  pendingId: string,
  orderId: string,
  provider?: PayPalProvider,
) {
  return callback(payload, pendingId, orderId, 'cancel', provider)
}

export async function recheckPayment(
  req: PayloadRequest,
  id: number,
  revision: number,
  provider?: PayPalProvider,
) {
  if (req.transactionID) throw unavailable()
  const result = await withReviewTransaction(req, async (current) => {
    const payment = await read(current, id)
    if (payment.revision !== revision) throw unavailable()
    return claim(current, payment, 'recheck', Date.now())
  })
  return execute(req.payload, result, 'recheck', provider)
}

export async function recoverPayments(
  payload: Payload,
  now = new Date(),
  shouldStop = () => false,
  provider?: PayPalProvider,
) {
  const due = { less_than_equal: now.toISOString() }
  const where: Where = {
    or: [
      {
        status: { equals: 'checkout_created' },
        or: [{ expiresAt: due }, { expiresAt: { exists: false } }],
      },
      {
        status: { in: ['creating', 'capture_started', 'settlement_pending', 'captured'] },
        or: [{ reconcileAfter: due }, { reconcileAfter: { exists: false } }],
      },
    ],
  }
  const { docs } = await payload.find({
    collection,
    overrideAccess: true,
    depth: 0,
    limit: 20,
    sort: ['reconcileAfter', 'id'],
    select: { revision: true },
    where,
  })
  let processed = 0
  let failed = false
  for (const row of docs) {
    if (shouldStop()) break
    try {
      const result = await withRegistrationTransaction(
        await createLocalReq({}, payload),
        async (req) => {
          const p = await read(req, row.id)
          if (p.revision !== row.revision) return null
          return claim(req, p, 'recover', now.getTime())
        },
      )
      if (!result) continue
      await execute(payload, result, 'recover', provider)
      processed++
    } catch {
      failed = true
    }
  }
  if (failed) throw new Error('Zahlungsabgleich unvollständig.')
  return processed
}

// Request IDs correlate interrupted creates with provider reports. They do
// not authorize replay. Only a fresh lookup of an identified order is safe.
export async function investigateOrder(
  req: PayloadRequest,
  id: number,
  revision: number,
  orderId: string,
  note: string,
  provider?: Pick<PayPalProvider, 'lookup'>,
) {
  if (
    req.transactionID ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(orderId) ||
    !note.trim() ||
    note.length > 1000
  )
    throw new APIError('Auftragsnummer und Belegreferenz angeben.', 400)
  const check = async (current: PayloadRequest) => {
    const p = await read(current, id)
    if (
      p.status !== 'requires_review' ||
      p.resolvedAt ||
      p.reconcileOwner ||
      p.reviewedBy !== current.user!.id ||
      p.revision !== revision ||
      p.provider !== 'paypal' ||
      !p.paymentEnvironment ||
      !p.pendingId ||
      p.sourceId ||
      p.legacyId ||
      p.captureStateVersion !== 1 ||
      (p.orderId && p.orderId !== orderId) ||
      p.captureId ||
      p.paidAt ||
      p.capturedAmountCents != null ||
      p.capturedCurrency ||
      p.captureStatus ||
      p.registration
    )
      throw unavailable()
    // Never release a reservation with an unaccounted prior observation.
    if (p.observation) {
      const o = p.observation
      if (
        typeof o !== 'object' ||
        Array.isArray(o) ||
        o.captureId ||
        o.additionalCaptures ||
        o.orderId !== orderId ||
        o.customId !== p.pendingId ||
        o.currency !== p.expectedCurrency ||
        o.amountCents !== p.expectedAmountCents ||
        !['CREATED', 'APPROVED', 'PAYER_ACTION_REQUIRED', 'VOIDED'].includes(String(o.status))
      )
        throw unavailable()
    }
    const [conflict] = await (
      await paymentCaseDb(current)
    ).all(sql`SELECT 1 FROM course_payments p
      WHERE p.id=${id} AND ${lateCaptures} IS NOT NULL`)
    if (conflict) throw unavailable()
    return p
  }
  const initial = await withCourseTransaction(req, check)
  const observation = await (provider ?? payPalProvider(initial.paymentEnvironment!)).lookup(
    orderId,
  )
  if (!matches({ ...initial, orderId }, observation) || !observation.status)
    throw new APIError('Der Anbieterbeleg passt nicht zur Reservierung.', 409)
  const claimed = await withCourseTransaction(req, async (current) => {
    const p = await check(current)
    if (
      initial.paymentEnvironment !== p.paymentEnvironment ||
      !matches({ ...p, orderId }, observation)
    )
      throw unavailable()
    const lastLookupAt = new Date().toISOString()
    const data = { orderId, lastLookupAt, lastError: null, observation: { ...observation } }
    await audit(current, p, 'investigated', { ...data, reason: note.trim() })
    if (
      observation.status === 'VOIDED' &&
      observation.voidedWithoutCapture &&
      !observation.captureId &&
      !observation.paidAt
    ) {
      const reservation = Number(p.reservation)
      const linked = await current.payload.count({
        collection: 'course-registrations',
        ...options(current),
        where: { reservation: { equals: reservation } },
      })
      const claim = await current.payload.findByID({
        collection: 'course-reservations',
        id: reservation,
        ...options(current),
      })
      if (
        linked.totalDocs ||
        claim.course !== p.course ||
        registrationFingerprint(
          Number(p.course),
          validateRegistration(p.registrationInput as unknown as RegistrationInput),
        ) !== claim.fingerprint
      )
        throw unavailable()
      await current.payload.update({
        ...options(current),
        collection: 'course-reservations',
        id: reservation,
        data: { fingerprint: 'released:' + id },
      })
      const closed = await change(current, p, {
        ...data,
        ...release,
        resolvedAt: lastLookupAt,
        resolution: note.trim(),
      })
      await audit(current, closed, 'voided', { orderId })
      return closed
    }
    if (!observation.captureId)
      return review(current, p, 'Auftrag gefunden. Kein eindeutiger Abschlussnachweis.', data)
    const bound = await change(current, p, {
      orderId,
      reconcileOwner: randomUUID(),
      reconcileAfter: delay(),
    })
    return observe(current, bound, observation)
  })
  if (claimed.status === 'captured') {
    return withCourseTransaction(req, (current) => finalize(current, claimed))
  }
  return claimed
}
