import Link from 'next/link'
import { redirect } from 'next/navigation'
import { APIError } from 'payload'
import { trustredRoles, userHasRole } from '@/access/hasRole'
import { courseRevenue } from '@/lib/trustred/courses/revenue'
import { courseOverview, listCourses } from '@/lib/trustred/courses/queries'
import { changeCourseStaff, listCourseStaff } from '@/lib/trustred/courses/staff'
import { formatManageDateTime } from '@/lib/trustred/manage-format'
import { consumeRateLimit } from '@/lib/trustred/rate-limit'
import { getSiteTimeZone } from '@/lib/trustred/time'
import { courseContext, courseMutationContext, statusLabels, formatRevenue } from './context'

const staffLabels = {
  'course-viewer': 'Lesen',
  'course-approver': 'Anmeldungen prüfen',
  'course-admin': 'Kurse verwalten',
}

const messages = new Map([
  ['invalid', 'Bitte prüfe die E-Mail-Adresse und den ausgewählten Zugriff.'],
  ['denied', 'Diese Änderung ist nicht zulässig.'],
  ['revoked', 'Kurszugang entzogen.'],
  ['granted', 'Kurszugang für das bestehende Konto aktualisiert.'],
  ['invited', 'Einladung versendet.'],
  [
    'unsent',
    'Konto angelegt. Der Versand ist fehlgeschlagen. Bitte E-Mail-Einstellungen prüfen. Die eingeladene Person kann unter /admin/forgot einen neuen Link anfordern.',
  ],
  ['limit', 'Zu viele Änderungen. Bitte später erneut versuchen.'],
])

async function updateStaff(data: FormData) {
  'use server'
  const { req, user } = await courseMutationContext()
  if (!consumeRateLimit('course-grants:' + user.id, 30, 60_000).allowed) {
    redirect('/manage/courses?result=limit')
  }
  const result = await changeCourseStaff(req, String(data.get('email')), String(data.get('action')))
  redirect('/manage/courses?result=' + result)
}

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{
    result?: string
    status?: string
    from?: string
    to?: string
    page?: string
    staffPage?: string
  }>
}) {
  const { req, user, canManageCourses, canReviewCourses } = await courseContext()
  const params = await searchParams
  const message = messages.get(params.result ?? '')
  const status =
    params.status === 'draft' || params.status === 'active' || params.status === 'archived'
      ? params.status
      : undefined
  const from = typeof params.from === 'string' ? params.from : ''
  const to = typeof params.to === 'string' ? params.to : ''
  const page = Number(params.page)
  const staff = canManageCourses ? await listCourseStaff(req, Number(params.staffPage)) : null
  const staffHref = (number: number) =>
    '?' +
    new URLSearchParams({
      from,
      to,
      status: status ?? '',
      page: String(page || 1),
      staffPage: String(number),
    }) +
    '#einstellungen'
  const zone = getSiteTimeZone()
  const courses = await listCourses(req, { status, from, to, page }, zone).catch((error) => {
    if (error instanceof APIError && error.status === 400 && error.isPublic) return error.message
    throw error
  })
  const { totals, upcoming, operations } = await courseOverview(req)
  const revenue =
    canReviewCourses && typeof courses !== 'string' && courses.docs.length
      ? await courseRevenue(
          req,
          courses.docs.map(({ id }) => id),
        )
      : null
  const href = (number: number) =>
    '?' + new URLSearchParams({ from, to, status: status ?? '', page: String(number) })
  return (
    <div className="grid gap-6">
      <section className="ff-card">
        <h2 className="text-2xl">Kursübersicht</h2>
        <p className="my-4">
          Dein Zugriff · {canManageCourses ? 'Verwaltung' : canReviewCourses ? 'Prüfung' : 'Lesen'}
        </p>
        {canManageCourses && (
          <Link className="ff-btn-accent" href="/manage/courses/new">
            Kurs anlegen
          </Link>
        )}
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="ff-card grid content-start gap-3">
          <h3 className="text-xl">Alle Anmeldungen · {totals.total}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              ['pending_review', 'Prüfung ausstehend', totals.pending],
              ['submitted', 'E-Mail unbestätigt', totals.unconfirmed],
              ['approved', 'Zugesagt', totals.approved],
              ['waitlisted', 'Warteliste', totals.waitlisted],
            ].map(([value, label, count]) => (
              <Link
                className="underline"
                key={value}
                href={
                  value === 'waitlisted'
                    ? '/manage/courses/waitlist'
                    : '/manage/courses/registrations?status=' + value
                }
              >
                {label} · {count}
              </Link>
            ))}
          </div>
        </section>
        <section className="ff-card grid content-start gap-3">
          <h3 className="text-xl">Nächste Kurse</h3>
          {!upcoming.length && <p>Keine bevorstehenden Kurse.</p>}
          {upcoming.map((item) => (
            <Link className="underline" key={item.id} href={'/manage/courses/' + item.id}>
              {formatManageDateTime(item.startsAt)} · {item.title}
            </Link>
          ))}
        </section>
        {operations && (
          <section id="zahlungen" className="ff-card grid gap-2 lg:col-span-2">
            <h3 className="text-xl">Zahlungen und Versand</h3>
            <p>
              Zahlungen zur Prüfung · {operations.review} · Abrechnung ausstehend ·{' '}
              {operations.pending}
            </p>
            <p>
              Fehlgeschlagene E-Mails · {operations.failed} ·{' '}
              <Link className="underline" href="/manage/courses/communication">
                Versand und Kursdienst
              </Link>
            </p>
          </section>
        )}
      </div>
      <form id="kurse" className="ff-card ff-form-grid md:grid-cols-4 md:items-end" method="get">
        <label>
          Status
          <select className="ff-input" name="status" defaultValue={status ?? ''}>
            <option value="">Alle</option>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Beginn von
          <input name="from" type="date" className="ff-input" defaultValue={from} />
        </label>
        <label>
          Beginn bis
          <input name="to" type="date" className="ff-input" defaultValue={to} />
        </label>
        <button type="submit" className="ff-btn-ghost">
          Filtern
        </button>
      </form>
      <section className="ff-card grid gap-4">
        {typeof courses === 'string' ? (
          <p role="alert">{courses}</p>
        ) : (
          <>
            <h3 className="text-xl">Kursübersicht · {courses.totalDocs}</h3>
            {!courses.docs.length && <p>Keine Kurse gefunden.</p>}
            <ul className="divide-y divide-neutral-200">
              {courses.docs.map((course) => (
                <li key={course.id} className="grid gap-2 py-4 md:grid-cols-3">
                  <div>
                    <Link className="font-semibold underline" href={'/manage/courses/' + course.id}>
                      {course.title}
                    </Link>
                    <p>{statusLabels[course.status]}</p>
                  </div>
                  <div>
                    {formatManageDateTime(course.startsAt)}
                    <p>{course.location}</p>
                  </div>
                  <div>
                    {course.approved} von {course.capacity} zugesagt · {course.remaining} frei
                    <Link
                      className="underline"
                      href={'/manage/courses/waitlist?courseId=' + course.id}
                    >
                      Warteliste · {course.waitlisted}
                    </Link>
                    <p>
                      <Link
                        className="underline"
                        href={'/manage/courses/registrations?courseId=' + course.id}
                      >
                        Anmeldungen · {course.total}
                      </Link>
                    </p>
                    {revenue && <p>Live-Einnahmen · {formatRevenue(revenue.get(course.id))}</p>}
                    {course.approved > course.capacity && <strong>Mehr Zusagen als Plätze</strong>}
                  </div>
                </li>
              ))}
            </ul>
            {courses.totalPages > 1 && (
              <nav aria-label="Kursseiten" className="flex flex-wrap gap-4">
                {courses.page > 1 && <Link href={href(courses.page - 1)}>Zurück</Link>}
                Seite {courses.page} von {courses.totalPages}
                {courses.page < courses.totalPages && (
                  <Link href={href(courses.page + 1)}>Weiter</Link>
                )}
              </nav>
            )}
          </>
        )}
      </section>
      {staff && (
        <section className="ff-card" id="einstellungen">
          <form action={updateStaff} className="ff-form-grid">
            <h3 className="text-xl">Kurszugang verwalten</h3>
            <p>
              Neue Konten erhalten eine Einladung. Bei bestehenden Konten werden ausschließlich die
              Kursrollen geändert.
            </p>
            <label>
              E-Mail
              <input type="email" name="email" maxLength={254} required className="ff-input" />
            </label>
            <label>
              Zugriff
              <select name="action" required className="ff-input" defaultValue="">
                <option value="" disabled>
                  Bitte auswählen
                </option>
                <option value="course-viewer">{staffLabels['course-viewer']}</option>
                <option value="course-approver">{staffLabels['course-approver']}</option>
                {userHasRole(user, trustredRoles.settings) && (
                  <option value="course-admin">{staffLabels['course-admin']}</option>
                )}
                <option value="revoke">Kurszugang entziehen</option>
              </select>
            </label>
            <button type="submit" className="ff-btn-accent w-fit">
              Zugriff ändern
            </button>
            {message && <p role="status">{message}</p>}
          </form>
          <h4 className="mt-6 text-lg">Direkt vergebene Kurszugänge</h4>
          <p>Konten mit übergeordnetem CMS-Zugriff werden hier nicht aufgeführt.</p>
          {!staff.docs.length && <p>Keine Kurszugänge auf dieser Seite.</p>}
          <ul className="divide-y">
            {staff.docs.map(({ email, role }) => (
              <li key={email} className="flex flex-wrap justify-between gap-2 py-2">
                <span className="break-all">{email}</span>
                <span>{staffLabels[role]}</span>
              </li>
            ))}
          </ul>
          {(staff.page > 1 || staff.hasNext) && (
            <nav aria-label="Kurszugänge" className="flex gap-4">
              {staff.page > 1 && <Link href={staffHref(staff.page - 1)}>Zurück</Link>}
              Seite {staff.page}
              {staff.hasNext && <Link href={staffHref(staff.page + 1)}>Weiter</Link>}
            </nav>
          )}
        </section>
      )}
    </div>
  )
}
