import { intakeReadiness } from './readiness'
import { sql } from '@payloadcms/db-sqlite'
import type { Payload, Where } from 'payload'
import { getMediaImage } from '../public-content'
import { checkoutPrice } from './checkout'
import { isCourseRegistrationOpen } from './validation'

type Selection = {
  ids?: number[]
  includePast?: boolean
  page?: number
  limit?: number
  slug?: string
}

export async function listPublicCourses(payload: Payload, selection: Selection = {}) {
  const settings = await payload.findGlobal({
    slug: 'course-settings',
    overrideAccess: true,
    select: { mode: true, paymentsEnabled: true, paymentEnvironment: true, defaultCurrency: true },
  })
  if (settings.mode !== 'open' && settings.mode !== 'paused') return null
  const ready = settings.mode === 'open' ? await intakeReadiness(payload) : null
  const now = Date.now()
  const ids = selection.ids && [
    ...new Set(selection.ids.filter((id) => Number.isSafeInteger(id) && id > 0)),
  ]
  const limit = selection.limit ?? 12
  const requestedPage = selection.page ?? 1
  const page =
    Number.isInteger(requestedPage) &&
    requestedPage > 0 &&
    Number.isSafeInteger(requestedPage * limit)
      ? requestedPage
      : 1
  if (ids?.length === 0) return { docs: [], page, totalPages: 0 }
  const where: Where = { status: { equals: 'active' } }
  if (!selection.includePast) where.startsAt = { greater_than: new Date(now).toISOString() }
  if (ids) where.id = { in: ids }
  if (selection.slug !== undefined) where.slug = { equals: selection.slug }
  // The private collection has no public API. Always apply the same status filter
  // and explicit projection here, including when staff preview a page.
  const result = await payload.find({
    collection: 'courses',
    overrideAccess: true,
    depth: 1,
    where,
    sort: ['startsAt', 'id'],
    limit: ids ? ids.length : limit,
    page: ids ? 1 : page,
    select: {
      title: true,
      slug: true,
      location: true,
      description: true,
      startsAt: true,
      endsAt: true,
      status: true,
      capacity: true,
      waitingListEnabled: true,
      registrationOpensAt: true,
      registrationClosesAt: true,
      pricingType: true,
      feeAmountCents: true,
      feeCurrency: true,
      featuredImage: true,
    },
  })
  const byId = new Map(result.docs.map((row) => [row.id, row]))
  const courses = ids
    ? ids.flatMap((id) => byId.get(id) ?? []).slice(0, selection.limit)
    : result.docs
  const counts = new Map<number, number>()
  if (courses.length) {
    const keys = sql.join(
      courses.map((c) => sql`${c.id}`),
      sql`, `,
    )
    const rows = await payload.db.drizzle.all<{ id: number; approved: number }>(sql`
      SELECT course_id AS id, COUNT(*) AS approved FROM course_registrations
      WHERE course_id IN (${keys}) AND status='approved' GROUP BY course_id
    `)
    for (const row of rows) counts.set(row.id, row.approved)
  }
  const docs = courses.map((course) => {
    const remaining = Math.max(0, course.capacity - (counts.get(course.id) ?? 0))
    const paid = course.pricingType === 'paid'
    const price = paid ? checkoutPrice(course, settings) : null
    const withinWindow = isCourseRegistrationOpen(course, now)
    let unavailable: string | undefined
    if (Date.parse(course.startsAt) <= now) unavailable = 'Kurs hat bereits begonnen'
    else if (settings.mode === 'paused' || ready?.issues.length) unavailable = 'Anmeldung pausiert'
    else if (course.registrationOpensAt && Date.parse(course.registrationOpensAt) > now)
      unavailable = 'Anmeldung noch nicht geöffnet'
    else if (!withinWindow) unavailable = 'Anmeldefrist abgelaufen'
    else if (!remaining && !course.waitingListEnabled) unavailable = 'Ausgebucht'
    else if (paid && !price) unavailable = 'Zahlung derzeit nicht verfügbar'
    const canRegister = !unavailable
    const statusLabel = unavailable ?? (remaining ? 'Anmeldung möglich' : 'Warteliste')
    const fee = !paid
      ? 'Kostenlos'
      : course.feeAmountCents
        ? (course.feeAmountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 }) +
          ' ' +
          (course.feeCurrency || settings.defaultCurrency)
        : 'Preis nicht verfügbar'
    return {
      id: course.id,
      title: course.title,
      slug: course.slug,
      description: course.description,
      location: course.location,
      startsAt: course.startsAt,
      endsAt: course.endsAt,
      registrationOpensAt: course.registrationOpensAt,
      registrationClosesAt: course.registrationClosesAt,
      remaining,
      capacity: course.capacity,
      waitingListEnabled: !!course.waitingListEnabled,
      image: getMediaImage(course.featuredImage, selection.slug ? 'feature' : 'card'),
      fee,
      price,
      canRegister,
      disclosureVersion: canRegister ? ready?.version : undefined,
      statusLabel,
      actionLabel: canRegister
        ? remaining
          ? 'Jetzt anmelden'
          : 'Auf die Warteliste'
        : 'Kurs ansehen',
    }
  })
  return { docs, page, totalPages: ids ? 1 : result.totalPages }
}
export type PublicCourse = NonNullable<
  Awaited<ReturnType<typeof listPublicCourses>>
>['docs'][number]

export async function getPublicCourse(payload: Payload, slug: string) {
  if (!slug) return null
  const result = await listPublicCourses(payload, { slug, limit: 1, includePast: true })
  return result?.docs[0] ?? null
}
