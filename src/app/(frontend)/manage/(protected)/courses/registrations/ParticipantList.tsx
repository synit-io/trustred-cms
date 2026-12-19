import Link from 'next/link'
import { APIError } from 'payload'
import { notFound } from 'next/navigation'

import {
  listParticipants,
  participantStates,
  type ParticipantParams,
} from '@/lib/trustred/courses/participant-lists'
import { getCourse } from '@/lib/trustred/courses/queries'
import { formatManageDateTime } from '@/lib/trustred/manage-format'
import { getSiteTimeZone } from '@/lib/trustred/time'
import { courseContext } from '../context'
import { RegistrationActions } from './RegistrationActions'

export async function ParticipantList({
  params,
  waitlist = false,
}: {
  params: ParticipantParams
  waitlist?: boolean
}) {
  const { req, canReviewCourses } = await courseContext()
  const path = waitlist ? '/manage/courses/waitlist' : '/manage/courses/registrations'
  const data = await listParticipants(req, params, getSiteTimeZone(), waitlist).catch((error) => {
    if (error instanceof APIError && error.status === 400) return error.message
    throw error
  })
  if (typeof data === 'string')
    return (
      <section className="ff-card grid gap-3">
        <p role="alert">{data}</p>
        <Link href={path}>Filter zurücksetzen</Link>
      </section>
    )
  const { page, totalPages, courses, docs, totals } = data
  const filters = new URLSearchParams()
  for (const key of ['q', 'courseId', 'dateFrom', 'dateTo', 'status']) {
    const value = params[key]
    if (typeof value === 'string' && value) filters.set(key, value)
  }
  if (waitlist) filters.set('status', 'waitlisted')
  const courseId = filters.get('courseId')
  const scoped = courseId && courseId !== 'all'
  const course = scoped ? await getCourse(req, Number(courseId)) : null
  if (scoped && !course) notFound()
  function pageUrl(number: number) {
    const search = new URLSearchParams(filters)
    search.set('page', String(number))
    return path + '?' + search
  }
  const back = pageUrl(page)
  return (
    <div className="grid gap-6">
      <section className="ff-card grid gap-3">
        {course ? (
          <Link href={'/manage/courses/' + course.id}>Zurück zum Kurs</Link>
        ) : (
          <Link href="/manage/courses">Zurück zur Übersicht</Link>
        )}
        <h2 className="text-2xl">
          {waitlist ? 'Warteliste' : 'Anmeldungen'}
          {course && ' · ' + course.title}
        </h2>
        {course && (
          <p>
            {course.remaining} Plätze frei · {course.waitlisted} auf der Warteliste
          </p>
        )}
        {params.result === 'saved' && <p role="status">Entscheidung gespeichert.</p>}
        {params.result === 'queued' && <p role="status">E-Mail zum Versand vorgemerkt.</p>}
      </section>
      <form className="ff-card ff-form-grid md:grid-cols-3 md:items-end" method="get">
        <label>
          Name, E-Mail oder Kurs
          <input
            className="ff-input"
            name="q"
            type="search"
            defaultValue={filters.get('q') ?? ''}
          />
        </label>
        <label>
          Kurs
          <select className="ff-input" name="courseId" defaultValue={courseId ?? 'all'}>
            <option value="all">Alle Kurse</option>
            {courses.map(({ id, title }) => (
              <option key={id} value={id}>
                {title}
              </option>
            ))}
          </select>
        </label>
        {!waitlist && (
          <label>
            Status
            <select
              className="ff-input"
              name="status"
              defaultValue={filters.get('status') ?? 'all'}
            >
              <option value="all">Alle</option>
              {Object.entries(participantStates).map(([key, title]) => (
                <option key={key} value={key}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Angemeldet von
          <input
            type="date"
            name="dateFrom"
            className="ff-input"
            defaultValue={filters.get('dateFrom') ?? ''}
          />
        </label>
        <label>
          Angemeldet bis
          <input
            type="date"
            name="dateTo"
            className="ff-input"
            defaultValue={filters.get('dateTo') ?? ''}
          />
        </label>
        <button className="ff-btn-ghost" type="submit">
          Filtern
        </button>
        <Link href={path}>Filter zurücksetzen</Link>
      </form>
      <section className="ff-card grid gap-3">
        <p>
          {totals.total} Treffer
          {!waitlist && (
            <>
              {' '}
              · {totals.submitted} unbestätigt · {totals.pending} zur Prüfung · {totals.approved}{' '}
              zugesagt · {totals.waitlisted} auf der Warteliste
            </>
          )}
        </p>
        {canReviewCourses && (
          <a
            target="_blank"
            rel="noopener"
            className="underline"
            href={'/manage/courses/exports/registrations.csv?' + filters}
          >
            CSV herunterladen (v2, Kurssummen je Zahlungsumgebung über alle Anmeldungen)
          </a>
        )}
        {!docs.length && <p>Keine Anmeldungen gefunden.</p>}
      </section>
      {docs.map((row) => (
        <section className="ff-card grid gap-4" key={row.id + ':' + row.updatedAt}>
          <h3 className="text-xl">
            <Link
              className="underline"
              href={'/manage/courses/registrations/' + row.id + '?' + new URLSearchParams({ back })}
            >
              {row.firstName} {row.lastName}
            </Link>
          </h3>
          {!course && <Link href={'/manage/courses/' + row.courseId}>{row.courseTitle}</Link>}
          <p>
            {row.email} · {formatManageDateTime(row.submittedAt)}
          </p>
          <strong>
            {participantStates[row.status]}
            {row.waitingListPosition ? ' · Platz ' + row.waitingListPosition : ''}
          </strong>
          {row.adminMessage && <p>Letzte Nachricht · {row.adminMessage}</p>}
          {row.internalNotes && <p>Interne Notiz · {row.internalNotes}</p>}
          {canReviewCourses && (
            <RegistrationActions
              row={row}
              courseId={row.courseId}
              waitingListEnabled={!!row.waitingListEnabled}
              returnTo={back}
            />
          )}
        </section>
      ))}
      {totalPages > 1 && (
        <nav className="flex gap-4" aria-label="Anmeldungen">
          {page > 1 && <Link href={pageUrl(page - 1)}>Zurück</Link>}
          <span>
            Seite {page} von {totalPages}
          </span>
          {page < totalPages && <Link href={pageUrl(page + 1)}>Weiter</Link>}
        </nav>
      )}
    </div>
  )
}
