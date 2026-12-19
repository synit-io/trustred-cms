import Image from 'next/image'
import Link from 'next/link'
import type { PublicCourse } from '@/lib/trustred/courses/public'
import { formatDateTime, formatDateTimeRange } from '@/lib/trustred/public-content'

export function CourseFacts({
  course,
  showAvailability = true,
}: {
  course: PublicCourse
  showAvailability?: boolean
}) {
  return (
    <div className="grid gap-2 text-neutral-700">
      <p className="font-semibold">{formatDateTimeRange(course.startsAt, course.endsAt)}</p>
      <p>
        {course.location} · {course.fee}
      </p>
      {course.registrationOpensAt && (
        <p>Anmeldung ab {formatDateTime(course.registrationOpensAt)}</p>
      )}
      <p>Anmeldeschluss · {formatDateTime(course.registrationClosesAt ?? course.startsAt)}</p>
      {showAvailability && (
        <>
          <p>
            {course.remaining} von {course.capacity} Plätzen frei ·{' '}
            {course.waitingListEnabled ? 'Mit Warteliste' : 'Ohne Warteliste'}
          </p>
          <p className="font-semibold text-neutral-900">{course.statusLabel}</p>
        </>
      )}
    </div>
  )
}

export function CourseCards({
  courses,
  showAvailability = true,
}: {
  courses: PublicCourse[]
  showAvailability?: boolean
}) {
  return (
    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
      {courses.map((course) => (
        <article
          key={course.id}
          className="ff-card flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]"
        >
          {course.image?.src && (
            <Image
              {...course.image}
              src={course.image.src}
              alt={course.image.alt}
              className="aspect-video w-full rounded-lg object-cover"
            />
          )}
          <h3 className="text-2xl">{course.title}</h3>
          <CourseFacts course={course} showAvailability={showAvailability} />
          <Link className="ff-btn-ghost mt-auto w-fit" href={'/kurse/' + course.slug}>
            Kurs ansehen<span className="sr-only"> · {course.title}</span>
          </Link>
        </article>
      ))}
    </div>
  )
}
