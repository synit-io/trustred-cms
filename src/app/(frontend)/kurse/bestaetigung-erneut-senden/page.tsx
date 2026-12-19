import { CoursePageFallback } from '../CoursePageFallback'
import { formatDateTime } from '@/lib/trustred/public-content'
import { getPayloadClient } from '@/lib/trustred/cms'
import { getCourseMode } from '@/lib/trustred/courses/settings'
import { notFound } from 'next/navigation'
import { IntakeForm } from '../IntakeForm'

export default async function ResendPage({
  searchParams,
}: {
  searchParams: Promise<{ courseId?: string }>
}) {
  const payload = await getPayloadClient()
  if ((await getCourseMode(payload)) === 'disabled')
    return <CoursePageFallback path="kurse/bestaetigung-erneut-senden" />
  const { courseId } = await searchParams
  if (
    courseId !== undefined &&
    (typeof courseId !== 'string' ||
      !/^[1-9]\d*$/.test(courseId) ||
      !Number.isSafeInteger(Number(courseId)))
  )
    notFound()
  // A direct reissue link can refer to an archived paid course. Do not
  // reveal that course here. The server verifies each participant separately.
  const choices = courseId
    ? []
    : (
        await payload.find({
          collection: 'courses',
          overrideAccess: true,
          depth: 0,
          pagination: false,
          where: { status: { equals: 'active' } },
          select: { title: true, startsAt: true },
          sort: ['-startsAt', 'id'],
        })
      ).docs
  return (
    <>
      <h1 className="text-3xl">Bestätigungslink erneut anfordern</h1>
      <p>Verwende die E-Mail-Adresse deiner Anmeldung.</p>
      {courseId || choices.length ? (
        <IntakeForm action="resend" label="Link erneut senden">
          {courseId ? (
            <input type="hidden" name="courseId" value={courseId} />
          ) : (
            <label className="grid-cols-1">
              Kurs
              <select name="courseId" className="ff-input" required defaultValue="">
                <option value="" disabled>
                  Bitte wählen
                </option>
                {choices.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title} · {formatDateTime(c.startsAt)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="grid-cols-1">
            E-Mail-Adresse
            <input
              type="email"
              name="email"
              className="ff-input"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
        </IntakeForm>
      ) : (
        <p>Derzeit sind keine Kurse verfügbar.</p>
      )}
    </>
  )
}
