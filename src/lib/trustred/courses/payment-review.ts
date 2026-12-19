import { paymentEnvironment, registrationEnvironment } from './revenue'
import { lateCaptures, openPaymentCase, paymentCaseDb } from './payment-cases'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'
import { getCoursePermissions } from '@/access/courses'
import type { CoursePayment } from '@/payload-types'
import { getCourseMode } from './settings'
import { withCourseTransaction } from './transaction'

export const paymentStates = {
  creating: 'Auftrag wird angelegt',
  checkout_created: 'Zahlung offen',
  capture_started: 'Einzug gestartet',
  settlement_pending: 'Abrechnung ausstehend',
  captured: 'Eingezogen',
  finalized: 'Abgeschlossen',
  requires_review: 'Prüfung erforderlich',
} satisfies Record<CoursePayment['status'], string>

type Case = Pick<
  CoursePayment,
  | 'id'
  | 'revision'
  | 'status'
  | 'provider'
  | 'paymentEnvironment'
  | 'expectedAmountCents'
  | 'expectedCurrency'
  | 'capturedAmountCents'
  | 'capturedCurrency'
  | 'captureStatus'
  | 'orderId'
  | 'requestId'
  | 'captureId'
  | 'lastLookupAt'
  | 'reviewReason'
  | 'resolution'
  | 'resolvedAt'
> & {
  canInvestigate: number
  lookupFailed: number
  released: number
  registrationId: number | null
  courseTitle: string
  reviewer: string | null
  reviewerId: number | null
  observedId: string | null
  observedStatus: string | null
  observedAmount: number | null
  observedCurrency: string | null
  additional: string | null
  lateCaptures: string | null
}

export async function paymentReviews(req: PayloadRequest, q = '', filter = 'open', page = 1) {
  if (
    !getCoursePermissions(req.user).canReviewCourses ||
    (await getCourseMode(req.payload, req)) === 'disabled'
  )
    throw new APIError('Kein Zugriff.', 403)
  const db = req.payload.db.drizzle
  const conditions = []
  const released = sql`claim.fingerprint='released:' || p.id`
  if (filter === 'open') conditions.push(openPaymentCase)
  else if (filter === 'released') conditions.push(released)
  else if (filter === 'resolved')
    conditions.push(sql`p.resolved_at IS NOT NULL AND NOT (${released})`)
  else if (Object.hasOwn(paymentStates, filter)) conditions.push(sql`p.status=${filter}`)
  else if (filter !== 'all') throw new APIError('Unbekannter Zahlungsstatus.', 400)
  const term = q.trim().toLowerCase()
  if (term)
    conditions.push(sql`(instr(lower(p.order_id),${term}) OR instr(lower(p.capture_id),${term})
    OR instr(lower(p.request_id),${term}) OR instr(lower(p.pending_id),${term}) OR instr(lower(c.title),${term})
    OR instr(lower(json_extract(p.observation,'$.captureId')),${term})
    OR instr(lower(json_extract(p.observation,'$.additionalCaptures')),${term})
    OR instr(lower(${lateCaptures}),${term}) OR p.id=${term})`)
  const source = sql`FROM course_payments p JOIN courses c ON p.course_id=c.id
   JOIN course_reservations claim ON claim.id=p.reservation_id
   LEFT JOIN users u ON u.id=p.reviewed_by_id
   WHERE ${conditions.length ? sql.join(conditions, sql` AND `) : sql`1`}`
  const { total } = await db.get<{ total: number }>(sql`SELECT COUNT(*) AS total ${source}`)
  const limit = 20
  const pages = Math.max(1, Math.ceil(total / limit))
  const current = Number.isSafeInteger(page) && page > 0 ? Math.min(page, pages) : 1
  const docs =
    await db.all<Case>(sql`SELECT p.id,p.revision,p.status,p.provider,p.payment_environment AS paymentEnvironment,
  p.expected_amount_cents AS expectedAmountCents,p.expected_currency AS expectedCurrency,
  p.captured_amount_cents AS capturedAmountCents,p.captured_currency AS capturedCurrency,
  p.capture_status AS captureStatus,p.request_id AS requestId,p.order_id AS orderId,p.capture_id AS captureId,
  p.last_lookup_at AS lastLookupAt,p.review_reason AS reviewReason,p.resolution,p.resolved_at AS resolvedAt,
  (p.source_id IS NULL AND p.legacy_id IS NULL AND p.capture_state_version=1 AND
   p.provider='paypal' AND p.pending_id IS NOT NULL AND p.payment_environment IS NOT NULL)
   AS canInvestigate,
  p.last_error='provider_unavailable' AS lookupFailed, (${released}) AS released,p.registration_id AS registrationId,c.title AS courseTitle,
  p.reviewed_by_id AS reviewerId,COALESCE(u.display_name,p.legacy_reviewer_id) AS reviewer,
  ${lateCaptures} AS lateCaptures,
  json_extract(p.observation,'$.captureId') AS observedId,
  json_extract(p.observation,'$.status') AS observedStatus,
  json_extract(p.observation,'$.amountCents') AS observedAmount,
  json_extract(p.observation,'$.currency') AS observedCurrency,
  json_extract(p.observation,'$.additionalCaptures') AS additional
  ${source} ORDER BY p.updated_at DESC,p.id DESC LIMIT ${limit} OFFSET ${(current - 1) * limit}`)
  // Gross booked captures only. Later reversals are distinct observations, not
  // negative registrations. The report never substitutes the current course fee.
  const totals = await db.all<{
    provider: string
    environment: string
    currency: string
    captured: number
    registered: number
  }>(sql`
    SELECT provider, environment, currency, SUM(captured) AS captured,SUM(registered) AS registered FROM (
    SELECT provider, ${paymentEnvironment} AS environment,
      COALESCE(NULLIF(UPPER(TRIM(captured_currency,char(9,10,11,12,13,32))),''),'UNKNOWN') AS currency,
    COALESCE(captured_amount_cents,0) AS captured,0 AS registered FROM course_payments p
    WHERE capture_id IS NOT NULL AND paid_at IS NOT NULL
    UNION ALL
    SELECT COALESCE(r.payment_provider,'UNKNOWN'),${registrationEnvironment},
    COALESCE(NULLIF(UPPER(TRIM(r.payment_currency,char(9,10,11,12,13,32))),''),'UNKNOWN'),
    0, COALESCE(r.payment_amount_cents,0) FROM course_registrations r
    LEFT JOIN course_payments p ON p.registration_id=r.id WHERE r.payment_status='paid'
    ) GROUP BY provider, environment, currency ORDER BY provider, environment, currency`)
  return { docs, total, totals, page: current, pages }
}

export type ReviewAction = 'takeLate' | 'dispose' | 'assign' | 'resolve' | 'reopen'

export async function reviewPayment(
  req: PayloadRequest,
  id: number,
  revision: number,
  action: ReviewAction,
  note = '',
  evidence = '',
) {
  return withCourseTransaction(req, async (current) => {
    const { payload, user } = current
    const options = { req: current, overrideAccess: true, depth: 0 }
    const payment = await payload.findByID({
      collection: 'course-payments',
      id,
      ...options,
      disableErrors: true,
    })
    if (action === 'takeLate' || action === 'dispose') {
      const row = await (
        await paymentCaseDb(current)
      ).get<{ ids: string | null }>(
        sql`SELECT ${lateCaptures} AS ids FROM course_payments p WHERE p.id=${id}`,
      )
      if (
        !payment ||
        payment.revision !== revision ||
        !row?.ids ||
        evidence !== row.ids ||
        payment.reconcileOwner ||
        !evidence.split(',').every((value) => /^[a-zA-Z0-9_-]{1,128}$/.test(value))
      )
        throw new APIError('Prüffall geändert oder gesperrt. Bitte neu laden.', 409)
      if (
        action === 'dispose' &&
        (payment.reviewedBy !== user!.id || !note.trim() || note.length > 1000)
      )
        throw new APIError('Bitte zuerst übernehmen und Abgleich mit Belegreferenz angeben.', 409)
      await payload.update({
        collection: 'course-payments',
        id,
        ...options,
        data: { reviewedBy: user!.id, revision: revision + 1 },
      })
      await payload.create({
        collection: 'course-activity',
        ...options,
        data: {
          entityType: 'payment',
          entityId: String(id),
          actor: user!.id,
          action: 'payment.' + action,
          occurredAt: new Date().toISOString(),
          newValue: {
            captures: evidence.split(','),
            revision: revision + 1,
            resolution: action === 'dispose' ? note.trim() : null,
          },
        },
      })
      return
    }
    if (
      !payment ||
      payment.status !== 'requires_review' ||
      payment.revision !== revision ||
      !!payment.resolvedAt !== (action === 'reopen') ||
      (payment.reconcileOwner && !(Date.parse(payment.reconcileAfter ?? '') <= Date.now()))
    )
      throw new APIError('Prüffall ist gesperrt oder wurde geändert. Bitte neu laden.', 409)
    if (action === 'reopen') {
      const claim = await payload.findByID({
        collection: 'course-reservations',
        id: Number(payment.reservation),
        ...options,
      })
      if (claim.fingerprint === 'released:' + id)
        throw new APIError('Die Reservierung wurde bereits freigegeben.', 409)
    }
    const now = new Date().toISOString()
    const resolution = note.trim()
    if (action === 'resolve') {
      if (payment.reviewedBy !== user!.id)
        throw new APIError('Bitte zuerst die Prüfung übernehmen.', 409)
      if (!resolution || resolution.length > 1000)
        throw new APIError('Bitte Abgleich und Belegreferenz angeben.', 400)
      const observation = payment.observation
      if (
        payment.lastError === 'provider_unavailable' ||
        !payment.lastLookupAt ||
        !payment.orderId ||
        !payment.pendingId ||
        !observation ||
        typeof observation !== 'object' ||
        !('orderId' in observation) ||
        observation.orderId !== payment.orderId ||
        !('customId' in observation) ||
        observation.customId !== payment.pendingId ||
        !('status' in observation) ||
        typeof observation.status !== 'string' ||
        !['DECLINED', 'DENIED', 'FAILED', 'REFUNDED', 'REVERSED'].includes(observation.status) ||
        !payment.captureId ||
        !('captureId' in observation) ||
        observation.captureId !== payment.captureId ||
        !('currency' in observation) ||
        observation.currency !== payment.expectedCurrency ||
        !('amountCents' in observation) ||
        observation.amountCents !== payment.expectedAmountCents ||
        (payment.paidAt && !['REFUNDED', 'REVERSED'].includes(observation.status)) ||
        ('additionalCaptures' in observation &&
          (!Array.isArray(observation.additionalCaptures) || observation.additionalCaptures.length))
      )
        throw new APIError('Kein eindeutiger Abschlussnachweis. Anbieterstatus prüfen.', 409)
    } else if (action !== 'assign' && action !== 'reopen')
      throw new APIError('Unbekannte Aktion.', 400)
    // Keep the duplicate claim, payment status and registration untouched.
    const data = {
      reviewedBy: user!.id,
      revision: revision + 1,
      resolution: action === 'resolve' ? resolution : null,
      resolvedAt: action === 'resolve' ? now : null,
    }
    await payload.update({ collection: 'course-payments', id, ...options, data })
    await payload.create({
      collection: 'course-activity',
      ...options,
      data: {
        entityType: 'payment',
        entityId: String(id),
        action: 'payment.' + action,
        actor: user!.id,
        occurredAt: now,
        oldValue: {
          reviewedBy: payment.reviewedBy ?? null,
          resolution: payment.resolution ?? null,
          resolvedAt: payment.resolvedAt ?? null,
        },
        newValue: { ...data, lastLookupAt: payment.lastLookupAt ?? null },
      },
    })
  })
}
