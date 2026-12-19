import type { Payload } from 'payload'
import type { Event } from '@/payload-types'
import { listPublicCourses } from './public'

export type PublicEvent = Event & {
  courseAction?: { href: string; label: string; status: string } | null
}

export async function withEventActions(payload: Payload, events: Event[]): Promise<PublicEvent[]> {
  if (!events.length) return []

  // Anonymous event reads hide the relationship. Resolve only IDs for the
  // public events on this page, then apply the catalogue's publication rules.
  const links = await payload.find({
    collection: 'events',
    overrideAccess: true,
    depth: 0,
    pagination: false,
    select: { courseId: true },
    where: {
      id: { in: events.map((event) => event.id) },
      visibility: { equals: 'public' },
      courseId: { exists: true },
    },
  })
  const courseIds = new Map<number, number>()
  for (const link of links.docs) {
    if (typeof link.courseId === 'number') courseIds.set(link.id, link.courseId)
  }
  if (!courseIds.size) return events
  const result = await listPublicCourses(payload, {
    ids: [...courseIds.values()],
    includePast: true,
  })
  const courses = new Map(result?.docs.map((course) => [course.id, course]))
  return events.map((event) => {
    const id = courseIds.get(event.id)
    if (!id) return event
    const course = courses.get(id)
    return {
      ...event,
      courseAction: course
        ? {
            href: `/kurse/${encodeURIComponent(course.slug)}${course.canRegister ? '/anmeldung' : ''}`,
            label: course.actionLabel,
            status: course.statusLabel,
          }
        : null,
    }
  })
}
