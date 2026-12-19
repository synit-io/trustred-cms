import { sql } from '@payloadcms/db-sqlite'
import { createLocalReq, type Payload, type PayloadRequest } from 'payload'
import type { CourseNotification, CourseRegistration } from '@/payload-types'
import { getDateTimeParts, getSiteTimeZone } from '../time'
import { mailBrand, type MailCourse, reminderEventKey, renderCourseMail } from './templates'
import { withRegistrationTransaction } from './transaction'
import { courseReminderDate } from './validation'

const select = {
  firstName: true,
  lastName: true,
  email: true,
  status: true,
  submittedAt: true,
} as const
type Recipient = Pick<
  CourseRegistration,
  'id' | 'firstName' | 'lastName' | 'email' | 'status' | 'submittedAt'
>

async function enqueue(
  req: PayloadRequest,
  brand: Awaited<ReturnType<typeof mailBrand>>,
  row: Recipient,
  course: MailCourse,
  event?: CourseNotification,
) {
  const eventKey = event
    ? 'course_change:' + event.id + ':' + row.id
    : reminderEventKey(course, row)
  const options = { req, overrideAccess: true }
  const prior = await req.payload.count({
    collection: 'course-email-outbox',
    ...options,
    where: { eventKey: { equals: eventKey } },
  })
  if (prior.totalDocs) return { queued: 0, counted: 1 }
  if (row.status !== 'approved') return { queued: 0, counted: 0 }
  const templateKey = event?.event ?? 'course_reminder'
  await req.payload.create({
    collection: 'course-email-outbox',
    ...options,
    depth: 0,
    data: {
      registration: row.id,
      recipientEmail: row.email,
      templateKey,
      eventKey,
      status: 'queued',
      attempt: 0,
      ...renderCourseMail(brand, templateKey, row, course, { changes: event?.changes }),
      ...(!event && {
        reminderStartsAt: course.startsAt,
        reminderDaysBefore: course.reminderDaysBefore,
      }),
    },
  })
  return { queued: 1, counted: 1 }
}

function isSnapshot(value: unknown): value is MailCourse {
  return (
    !!value &&
    typeof value === 'object' &&
    'id' in value &&
    typeof value.id === 'number' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'location' in value &&
    typeof value.location === 'string' &&
    'startsAt' in value &&
    typeof value.startsAt === 'string' &&
    'endsAt' in value &&
    typeof value.endsAt === 'string'
  )
}

// A single transaction advances the cursor and enqueues the page together.
// Visit all submitted rows so an approval after a page is committed cannot replay it.
export async function processCourseNotifications(payload: Payload, limit = 20) {
  return withRegistrationTransaction(await createLocalReq({}, payload), async (req) => {
    const options = { req, overrideAccess: true, depth: 0 }
    const { docs: events, totalDocs } = await payload.find({
      collection: 'course-notifications',
      ...options,
      where: { completedAt: { exists: false } },
      limit: 10,
      sort: 'id',
    })
    let remaining = Math.min(100, limit)
    let queued = 0
    let completed = 0
    const brand = await mailBrand(req)
    for (const event of events) {
      if (remaining <= 0) break
      const course = event.courseSnapshot
      if (!isSnapshot(course) || course.id !== event.course)
        throw new Error('Invalid notification snapshot')
      const cursor = event.cursor
      const after =
        cursor &&
        typeof cursor === 'object' &&
        'submittedAt' in cursor &&
        typeof cursor.submittedAt === 'string' &&
        'id' in cursor &&
        typeof cursor.id === 'number'
          ? cursor
          : null
      const { docs } = await payload.find({
        collection: 'course-registrations',
        ...options,
        select,
        sort: ['submittedAt', 'id'],
        limit: remaining + 1,
        where: {
          course: { equals: course.id },
          submittedAt: { less_than_equal: event.cutoffAt },
          ...(after && {
            or: [
              { submittedAt: { greater_than: after.submittedAt } },
              { submittedAt: { equals: after.submittedAt }, id: { greater_than: after.id } },
            ],
          }),
        },
      })
      const page = docs.slice(0, remaining)
      let count = event.recipientCount
      for (const row of page) {
        const result = await enqueue(req, brand, row, course, event)
        queued += result.queued
        count += result.counted
      }
      const last = page.at(-1)
      const done = docs.length === page.length
      await payload.update({
        collection: 'course-notifications',
        id: event.id,
        ...options,
        data: {
          recipientCount: count,
          ...(last && { cursor: { submittedAt: last.submittedAt, id: last.id } }),
          ...(done && { completedAt: new Date().toISOString() }),
        },
      })
      if (done) completed++
      remaining -= page.length
    }
    return { queued, done: completed === totalDocs }
  })
}

// The durable event identity doubles as a restart checkpoint. Candidate reads
// happen outside the write transaction, then eligibility is rechecked under lock.
export async function enqueueCourseReminders(
  payload: Payload,
  now = new Date(),
  limit = 100,
  actual = now,
) {
  const zone = getSiteTimeZone()
  const { year, month, day } = getDateTimeParts(now, zone)
  const target = [year, month, day].join('-')
  const cutoff = actual.toISOString()
  let queued = 0
  let remaining = Math.min(100, limit)
  let page = 1
  for (; ; page++) {
    const courses = await payload.find({
      collection: 'courses',
      overrideAccess: true,
      depth: 0,
      limit: 100,
      page,
      sort: 'id',
      select: { startsAt: true, reminderDaysBefore: true },
      where: {
        status: { equals: 'active' },
        startsAt: {
          greater_than: cutoff,
          less_than: new Date(now.getTime() + 62 * 86400000).toISOString(),
        },
        reminderDaysBefore: { exists: true },
      },
    })
    for (const course of courses.docs) {
      if (courseReminderDate(course, zone) !== target) continue
      const prefix = [
        'course_reminder',
        course.id,
        course.startsAt,
        course.reminderDaysBefore,
        '',
      ].join(':')
      const candidates = await payload.db.drizzle.all<{ id: number }>(sql`
        SELECT r.id FROM course_registrations r WHERE r.course_id=${course.id} AND r.status='approved'
        AND NOT EXISTS (SELECT 1 FROM course_email_outbox j WHERE j.event_key=${prefix} || r.id)
        ORDER BY r.submitted_at,r.id LIMIT ${remaining + 1}`)
      if (!candidates.length) continue
      if (remaining <= 0) return { queued, done: false }
      const ids = candidates.slice(0, remaining).map((row) => row.id)
      await withRegistrationTransaction(await createLocalReq({}, payload), async (req) => {
        const options = { req, depth: 0, overrideAccess: true }
        const current = await payload.findByID({
          collection: 'courses',
          id: course.id,
          ...options,
          disableErrors: true,
        })
        if (
          !current ||
          current.status !== 'active' ||
          current.startsAt <= cutoff ||
          courseReminderDate(current, zone) !== target
        )
          return
        const { docs } = await payload.find({
          collection: 'course-registrations',
          ...options,
          select,
          limit: ids.length,
          where: { id: { in: ids }, course: { equals: current.id } },
        })
        const brand = await mailBrand(req)
        for (const row of docs) queued += (await enqueue(req, brand, row, current)).queued
      })
      remaining -= ids.length
      if (candidates.length > ids.length) return { queued, done: false }
    }
    if (!courses.hasNextPage) return { queued, done: true }
  }
}
