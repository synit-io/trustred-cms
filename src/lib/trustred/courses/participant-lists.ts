import { sql } from '@payloadcms/db-sqlite'
import { APIError, type PayloadRequest } from 'payload'

import { getCoursePermissions } from '@/access/courses'
import type { CourseRegistration } from '@/payload-types'
import { getCourseMode } from './settings'
import { courseDateRange } from './validation'

export const participantStates = {
  submitted: 'E-Mail noch nicht bestätigt',
  pending_review: 'Prüfung ausstehend',
  approved: 'Zugesagt',
  waitlisted: 'Warteliste',
  cancelled: 'Storniert',
  rejected: 'Abgelehnt',
} satisfies Record<CourseRegistration['status'], string>

export type ParticipantParams = Record<string, string | string[] | undefined>

export function participantFilter(params: ParticipantParams, zone: string) {
  function field(key: string) {
    const value = params[key]
    if (Array.isArray(value)) throw new APIError('Mehrdeutige Filter.', 400)
    return value ?? ''
  }
  const course = field('courseId')
  const status = field('status')
  const q = field('q').trim()
  const dates = courseDateRange(field('dateFrom'), field('dateTo'), zone)
  const conditions = []
  if (course && course !== 'all') {
    if (!/^[1-9]\d*$/.test(course) || !Number.isSafeInteger(Number(course)))
      throw new APIError('Ungültiger Kurs.', 400)
    conditions.push(sql`r.course_id = ${Number(course)}`)
  }
  if (status && status !== 'all') {
    if (!Object.hasOwn(participantStates, status)) throw new APIError('Ungültiger Status.', 400)
    conditions.push(sql`r.status = ${status}`)
  }
  if (dates.greater_than_equal) conditions.push(sql`r.submitted_at >= ${dates.greater_than_equal}`)
  if (dates.less_than) conditions.push(sql`r.submitted_at < ${dates.less_than}`)
  if (q) {
    // SQLite lower() only handles ASCII. Match each Unicode case pair literally,
    // including the capital sharp S, and escape all user-supplied GLOB operators.
    const literal = Array.from(q.toLowerCase(), (char) => {
      if ('[?*'.includes(char)) return '[' + char + ']'
      const upper = char === 'ß' ? 'ẞ' : char.toUpperCase()
      return upper === char || Array.from(upper).length !== 1 ? char : '[' + char + upper + ']'
    }).join('')
    conditions.push(sql`(r.first_name || ' ' || r.last_name || ' ' || r.email || ' ' || c.title)
      GLOB ${'*' + literal + '*'}`)
  }
  return conditions.length ? sql.join(conditions, sql` AND `) : sql`1`
}

type Participant = Pick<
  CourseRegistration,
  | 'id'
  | 'firstName'
  | 'lastName'
  | 'email'
  | 'submittedAt'
  | 'status'
  | 'updatedAt'
  | 'waitingListPosition'
  | 'adminMessage'
  | 'internalNotes'
> & {
  courseId: number
  courseTitle: string
  waitingListEnabled: number
}

type Totals = {
  total: number
  pending: number
  approved: number
  waitlisted: number
  submitted: number
}

export async function listParticipants(
  req: PayloadRequest,
  params: ParticipantParams,
  zone: string,
  waitlist = false,
) {
  const { canViewCourses, canReviewCourses } = getCoursePermissions(req.user)
  if (!canViewCourses || (await getCourseMode(req.payload, req)) === 'disabled') {
    throw new APIError('Kein Zugriff auf die Kursverwaltung.', 403)
  }
  const filter = participantFilter(waitlist ? { ...params, status: 'waitlisted' } : params, zone)
  const source = sql`FROM course_registrations r JOIN courses c ON c.id = r.course_id WHERE ${filter}`
  const db = req.payload.db.drizzle
  const totals = await db.get<Totals>(sql`SELECT COUNT(*) AS total,
    COUNT(*) FILTER (WHERE r.status='pending_review') AS pending,
    COUNT(*) FILTER (WHERE r.status='approved') AS approved,
    COUNT(*) FILTER (WHERE r.status='waitlisted') AS waitlisted,
    COUNT(*) FILTER (WHERE r.status='submitted') AS submitted
    ${source}`)
  if (!totals) throw new Error('Missing registration counts')
  const size = 50
  const totalPages = Math.max(1, Math.ceil(totals.total / size))
  const requested = Number(params.page)
  const page =
    Number.isSafeInteger(requested) && requested > 0 ? Math.min(requested, totalPages) : 1
  const order = waitlist
    ? sql`r.course_id, r.waiting_list_position, r.submitted_at, r.id`
    : sql`r.submitted_at DESC, r.id DESC`
  const docs =
    await db.all<Participant>(sql`SELECT r.id, r.first_name AS firstName, r.last_name AS lastName,
    r.email, r.status, r.submitted_at AS submittedAt, r.updated_at AS updatedAt,
    r.waiting_list_position AS waitingListPosition, r.course_id AS courseId,
    c.title AS courseTitle, c.waiting_list_enabled AS waitingListEnabled
    ${canReviewCourses ? sql`, r.internal_notes AS internalNotes, r.admin_message AS adminMessage` : sql``}
    ${source} ORDER BY ${order} LIMIT ${size} OFFSET ${(page - 1) * size}`)
  const courses = await db.all<{ id: number; title: string }>(
    sql`SELECT id, title FROM courses ORDER BY starts_at DESC, id DESC`,
  )
  return { docs, totals, page, totalPages, courses }
}
