import { APIError, type PayloadRequest } from 'payload'
import type { Course } from '@/payload-types'
import { getSiteTimeZone } from '@/lib/trustred/time'
import { withCourseTransaction } from './transaction'
import { validateCourse } from './validation'
import { isCourseDemo } from './demo'
export { isCourseDemo }

// The immediate SQLite transaction holds the writer lock from this read through commit.
async function currentCourse(req: PayloadRequest, id: number, revision: number) {
  if (!Number.isSafeInteger(id) || id < 1) throw new APIError('Ungültiger Kurs.', 400)
  const course = await req.payload.findByID({
    collection: 'courses',
    id,
    req,
    overrideAccess: true,
    depth: 0,
    disableErrors: true,
  })
  if (!course) throw new APIError('Kurs nicht gefunden.', 404)
  if (course.revision !== revision) {
    throw new APIError('Der Kurs wurde bereits geändert. Bitte neu laden.', 409)
  }
  return course
}

async function courseData(req: PayloadRequest, form: FormData, id?: number) {
  const data = validateCourse(form, getSiteTimeZone())
  if (data.featuredImage) {
    const media = await req.payload.findByID({
      collection: 'media',
      id: data.featuredImage,
      req,
      overrideAccess: false,
      depth: 0,
      disableErrors: true,
      select: { mimeType: true },
    })
    if (!media?.mimeType?.startsWith('image/')) {
      throw new APIError('Bitte ein vorhandenes Bild auswählen.', 400)
    }
  }
  const { docs } = await req.payload.find({
    collection: 'courses',
    where: { slug: { equals: data.slug } },
    select: { slug: true },
    depth: 0,
    req,
    overrideAccess: true,
    limit: 1,
  })
  if (docs[0] && docs[0].id !== id) throw new APIError('Dieser Slug ist bereits vergeben.', 409)
  return data
}

async function recordChange(req: PayloadRequest, before: Course | null, after: Course | null) {
  const actor = req.user!.id
  const occurredAt = new Date().toISOString()
  const archived = before && before.status !== 'archived' && after?.status === 'archived'
  const action = !before
    ? 'course.created'
    : !after
      ? 'course.deleted'
      : archived
        ? 'course.closed'
        : 'course.updated'
  await req.payload.create({
    collection: 'course-activity',
    req,
    overrideAccess: true,
    depth: 0,
    data: {
      entityType: 'course',
      entityId: String(after?.id ?? before?.id),
      actor,
      occurredAt,
      action,
      oldValue: before && { ...before },
      newValue: after && { ...after },
    },
  })
  if (!before || !after) return
  const changes: Record<string, { before: string; after: string }> = {}
  for (const field of ['location', 'startsAt', 'endsAt'] as const) {
    if (before[field] !== after[field])
      changes[field] = { before: before[field], after: after[field] }
  }
  if (!archived && !Object.keys(changes).length) return
  await req.payload.create({
    collection: 'course-notifications',
    req,
    overrideAccess: true,
    depth: 0,
    data: {
      course: after.id,
      courseSnapshot: { ...after },
      changes,
      actor,
      cutoffAt: occurredAt,
      event: archived ? 'course_cancelled' : 'course_critical_update',
      recipientCount: 0,
    },
  })
}

export function createCourse(req: PayloadRequest, form: FormData) {
  return withCourseTransaction(req, async (current) => {
    const course = await current.payload.create({
      collection: 'courses',
      req: current,
      overrideAccess: true,
      depth: 0,
      data: { ...(await courseData(current, form)), revision: 1 },
    })
    await recordChange(current, null, course)
    return course
  })
}

async function saveCourse(req: PayloadRequest, id: number, revision: number, form?: FormData) {
  return withCourseTransaction(req, async (current) => {
    const before = await currentCourse(current, id, revision)
    if (!form && before.status === 'archived') return before
    const data = form ? await courseData(current, form, id) : { status: 'archived' as const }
    const after = await current.payload.update({
      collection: 'courses',
      id,
      req: current,
      overrideAccess: true,
      depth: 0,
      data: { ...data, revision: revision + 1 },
    })
    await recordChange(current, before, after)
    return after
  })
}

export function updateCourse(req: PayloadRequest, id: number, revision: number, form: FormData) {
  return saveCourse(req, id, revision, form)
}

export function archiveCourse(req: PayloadRequest, id: number, revision: number) {
  return saveCourse(req, id, revision)
}

export function deleteCourse(req: PayloadRequest, id: number, revision: number) {
  return withCourseTransaction(req, async (current) => {
    if (isCourseDemo()) throw new APIError('Im Demomodus können keine Kurse gelöscht werden.', 403)
    const course = await currentCourse(current, id, revision)
    const where = { course: { equals: id } }
    for (const collection of [
      'course-registrations',
      'course-payments',
      'course-reservations',
      'events',
    ] as const) {
      const { totalDocs } = await current.payload.count({
        collection,
        req: current,
        overrideAccess: true,
        where: collection === 'events' ? { courseId: { equals: id } } : where,
      })
      if (totalDocs)
        throw new APIError(
          'Der Kurs hat Anmeldungen, Zahlungen, Reservierungen oder verknüpfte Termine.',
          409,
        )
    }
    // With no participants there are no recipients. Keep history in course-activity.
    const removed = await current.payload.delete({
      collection: 'course-notifications',
      req: current,
      overrideAccess: true,
      where,
      depth: 0,
    })
    if (removed.errors.length) throw new APIError('Kurs konnte nicht gelöscht werden.', 409)
    await current.payload.delete({
      collection: 'courses',
      id,
      req: current,
      overrideAccess: true,
      depth: 0,
    })
    await recordChange(current, course, null)
    return course
  })
}
