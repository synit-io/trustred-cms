import Link from 'next/link'

import { courseRevenue } from '@/lib/trustred/courses/revenue'
import { isCourseDemo } from '@/lib/trustred/courses/lifecycle'
import { formatManageDateTime as date } from '@/lib/trustred/manage-format'
import { getSiteTimeZone } from '@/lib/trustred/time'
import { submitCourse } from '../actions'
import { loadCourse, formatFee, formatRevenue, statusLabels } from '../context'
import { CourseForm } from '../CourseForm'

export default async function CoursePage({ params }: { params: Promise<{ id: string }> }) {
  const { req, course, canManageCourses, canReviewCourses } = await loadCourse((await params).id)
  const { id, revision } = course
  const facts = [
    ['Status', statusLabels[course.status]],
    ['Ort', course.location],
    ['Termin · ' + getSiteTimeZone(), date(course.startsAt) + ' – ' + date(course.endsAt)],
    [
      'Anmeldezeitraum',
      (course.registrationOpensAt ? date(course.registrationOpensAt) : 'Kein Beginn') +
        ' – ' +
        (course.registrationClosesAt ? date(course.registrationClosesAt) : 'Kein Ende'),
    ],
    [
      'Preis',
      course.pricingType === 'free'
        ? 'Kostenlos'
        : course.feeAmountCents
          ? formatFee(course.feeAmountCents) + ' ' + course.feeCurrency
          : 'Unbekannt',
    ],
    [
      'Erinnerung',
      course.reminderDaysBefore ? course.reminderDaysBefore + ' Tag(e) vorher' : 'Keine',
    ],
    ['Anmeldungen insgesamt', course.total],
    ['Zusagen', course.approved + ' von ' + course.capacity + ' · ' + course.remaining + ' frei'],
    [
      'Warteliste',
      course.waitlisted +
        ' · ' +
        (course.waitingListAvailable
          ? 'verfügbar'
          : course.waitingListEnabled
            ? 'aktiviert'
            : 'deaktiviert'),
    ],
  ]
  if (canReviewCourses) {
    const revenue = await courseRevenue(req, [id])
    facts.push(['Live-Einnahmen', formatRevenue(revenue.get(id))])
  }
  return (
    <div className="grid gap-6">
      <section className="ff-card grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link href="/manage/courses">Alle Kurse</Link>
          {canManageCourses && (
            <Link className="ff-btn-accent" href={'/manage/courses/' + id + '/edit'}>
              Bearbeiten
            </Link>
          )}
        </div>
        <h2 className="text-2xl">{course.title}</h2>
        <p className="whitespace-pre-wrap">{course.description}</p>
        <dl className="grid gap-2 sm:grid-cols-[auto_1fr] sm:gap-x-8">
          {facts.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-semibold">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <Link className="underline" href={'/manage/courses/registrations?courseId=' + id}>
          Anmeldungen {canReviewCourses ? 'prüfen' : 'anzeigen'} ({course.total})
        </Link>
        {course.approved > course.capacity && (
          <p role="alert">Mehr Zusagen als Plätze. Alle Zusagen bleiben bestehen.</p>
        )}
      </section>
      {canManageCourses && course.status !== 'archived' && (
        <section className="ff-card">
          <CourseForm
            action={submitCourse.bind(null, { type: 'archive', id, revision })}
            label="Kurs schließen"
          >
            <label className="grid-cols-[auto_1fr] items-center">
              <input type="checkbox" required name="confirm" />
              Kurs archivieren und Absage vormerken. Anmeldungen und Zahlungen bleiben erhalten.
            </label>
          </CourseForm>
        </section>
      )}
      {canManageCourses && !isCourseDemo() && !course.total && (
        <section className="ff-card">
          <CourseForm
            action={submitCourse.bind(null, { type: 'delete', id, revision })}
            label="Kurs löschen"
          >
            <label className="grid-cols-[auto_1fr] items-center">
              <input type="checkbox" required name="confirm" />
              Diesen Kurs unwiderruflich löschen. Nur ohne Anmeldungen, Zahlungen, Reservierungen und verknüpfte Termine möglich.
            </label>
          </CourseForm>
        </section>
      )}
    </div>
  )
}
