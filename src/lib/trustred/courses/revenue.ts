import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'
import { getCoursePermissions } from '@/access/courses'
import { getCourseMode } from './settings'

export type CurrencyRevenue = {
  environment: string
  currency: string
  totalRevenueCents: number
  paidRegistrationCount: number
}

// An import has its own provenance. Keep any recorded sandbox/live label
// without attributing imported amounts to this installation's live sales.
export const paymentEnvironment = sql`CASE
  WHEN p.source_id IS NOT NULL OR p.legacy_id IS NOT NULL THEN 'historical-' || COALESCE(p.payment_environment,'UNKNOWN')
  ELSE COALESCE(p.payment_environment,'UNKNOWN') END`
export const registrationEnvironment = sql`CASE
  WHEN r.source_id IS NOT NULL OR r.legacy_id IS NOT NULL THEN 'historical-' || COALESCE(p.payment_environment,'UNKNOWN')
  ELSE ${paymentEnvironment} END`

export async function assertRevenueAccess(req: PayloadRequest) {
  if (
    !getCoursePermissions(req.user).canReviewCourses ||
    (await getCourseMode(req.payload, req)) === 'disabled'
  )
    throw new APIError('Kein Zugriff auf die Umsätze.', 403)
}

export function revenueQuery(courseIds?: number[]) {
  const filter = courseIds
    ? sql`AND r.course_id IN (${sql.join(
        courseIds.map((id) => sql`${id}`),
        sql`, `,
      )})`
    : sql``
  return sql`
    SELECT r.course_id AS course, ${registrationEnvironment} AS environment,
      COALESCE(NULLIF(UPPER(TRIM(r.payment_currency, char(9,10,11,12,13,32))), ''), 'UNKNOWN') AS currency,
      SUM(CASE WHEN r.payment_amount_cents > 0 THEN r.payment_amount_cents ELSE 0 END) AS totalRevenueCents,
      COUNT(*) AS paidRegistrationCount
    FROM course_registrations r LEFT JOIN course_payments p ON p.registration_id=r.id
    WHERE r.payment_status = 'paid' ${filter}
    GROUP BY r.course_id, environment, currency ORDER BY r.course_id, environment, currency
  `
}

export async function courseRevenue(
  req: PayloadRequest,
  courseIds?: number[],
  environment = 'live',
) {
  await assertRevenueAccess(req)
  const totals = new Map<number, CurrencyRevenue[]>()
  if (courseIds?.length === 0) return totals
  const rows = await req.payload.db.drizzle.all<CurrencyRevenue & { course: number }>(
    revenueQuery(courseIds),
  )
  for (const { course, ...summary } of rows) {
    if (summary.environment !== environment) continue
    const groups = totals.get(course) ?? []
    groups.push(summary)
    totals.set(course, groups)
  }
  return totals
}
