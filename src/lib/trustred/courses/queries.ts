import { openPaymentCase } from './payment-cases'
import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest, type Where } from 'payload'

import { getCoursePermissions } from '@/access/courses'
import type { Course } from '@/payload-types'
import { getCourseMode } from './settings'
import { courseDateRange, isCourseRegistrationOpen } from './validation'

async function authorizeRead(req: PayloadRequest) {
  if (
    !getCoursePermissions(req.user).canViewCourses ||
    (await getCourseMode(req.payload, req)) === 'disabled'
  ) {
    throw new APIError('Kein Zugriff auf die Kursverwaltung.', 403)
  }
}

type Counts = { approved: number; waitlisted: number; total: number }

// Only aggregate the authorized page. The covering course/status index avoids
// reading participant details or issuing a separate query for every course.
async function withAvailability(req: PayloadRequest, courses: Course[]) {
  const counts = new Map<number, Counts>()
  if (courses.length) {
    const ids = sql.join(
      courses.map(({ id }) => sql`${id}`),
      sql`, `,
    )
    const rows = await req.payload.db.drizzle.all<Counts & { course: number }>(sql`
      SELECT course_id AS course, COUNT(*) AS total,
        SUM(status = 'approved') AS approved, SUM(status = 'waitlisted') AS waitlisted
      FROM course_registrations WHERE course_id IN (${ids}) GROUP BY course_id
    `)
    for (const row of rows) counts.set(row.course, row)
  }
  const now = Date.now()
  return courses.map((course) => {
    const { total, approved, waitlisted } = counts.get(course.id) ?? {
      total: 0,
      approved: 0,
      waitlisted: 0,
    }
    const remaining = Math.max(0, course.capacity - approved)
    return {
      ...course,
      total,
      approved,
      waitlisted,
      remaining,
      waitingListAvailable:
        remaining === 0 && !!course.waitingListEnabled && isCourseRegistrationOpen(course, now),
    }
  })
}

type Filters = { page?: number; from?: string; to?: string; status?: Course['status'] }

export async function listCourses(req: PayloadRequest, filters: Filters, zone: string) {
  await authorizeRead(req)
  const { from = '', to = '', status, page = 1 } = filters
  const where: Where = {}
  if (status) where.status = { equals: status }
  if (from || to) where.startsAt = courseDateRange(from, to, zone)
  const result = await req.payload.find({
    collection: 'courses',
    req,
    overrideAccess: true,
    depth: 0,
    where,
    limit: 25,
    page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    sort: ['startsAt', 'id'],
  })
  return {
    docs: await withAvailability(req, result.docs),
    page: result.page ?? 1,
    totalPages: result.totalPages,
    totalDocs: result.totalDocs,
  }
}

export async function getCourse(req: PayloadRequest, id: number) {
  await authorizeRead(req)
  if (!Number.isSafeInteger(id) || id < 1) return null
  const course = await req.payload.findByID({
    collection: 'courses',
    id,
    req,
    overrideAccess: true,
    depth: 0,
    disableErrors: true,
  })
  return course ? (await withAvailability(req, [course]))[0] : null
}

// Dashboard totals cover all courses, independent of filters on the catalog below.
export async function courseOverview(req: PayloadRequest, now = new Date()) {
  await authorizeRead(req)
  const db = req.payload.db.drizzle
  const totals = await db.get<{
    total: number
    pending: number
    unconfirmed: number
    approved: number
    waitlisted: number
  }>(sql`SELECT COUNT(*) AS total,
    COUNT(*) FILTER (WHERE status='pending_review') AS pending,
    COUNT(*) FILTER (WHERE status='submitted') AS unconfirmed,
    COUNT(*) FILTER (WHERE status='approved') AS approved,
    COUNT(*) FILTER (WHERE status='waitlisted') AS waitlisted
    FROM course_registrations`)
  const upcoming = await db.all<{ id: number; title: string; startsAt: string }>(
    sql`SELECT id, title, starts_at AS startsAt FROM courses
      WHERE status='active' AND starts_at >= ${now.toISOString()}
      ORDER BY starts_at, id LIMIT 5`,
  )
  const operations = getCoursePermissions(req.user).canReviewCourses
    ? await db.get<{ failed: number; review: number; pending: number }>(sql`SELECT
        (SELECT COUNT(*) FROM course_email_outbox WHERE status='failed') AS failed,
        (SELECT COUNT(*) FROM course_payments p WHERE ${openPaymentCase}) AS review,
        (SELECT COUNT(*) FROM course_payments WHERE status='settlement_pending') AS pending`)
    : null
  return { totals, upcoming, operations }
}
