import Link from 'next/link'
import type { PayloadRequest } from 'payload'

import { MediaSelectField } from '@/components/trustred/editorial/MediaSelectField'
import { getEditorialPermissions } from '@/lib/trustred/editorial'
import { formatSiteDateTimeInput, getSiteTimeZone } from '@/lib/trustred/time'
import type { Course, User } from '@/payload-types'
import { submitCourse } from './actions'
import { formatFee, statusLabels } from './context'
import { CourseForm } from './CourseForm'

function courseTime(value?: string | null) {
  if (!value) return ''
  const seconds = new Date(value).getUTCSeconds()
  return formatSiteDateTimeInput(value) + (seconds ? ':' + String(seconds).padStart(2, '0') : '')
}

const dates = [
  ['startsAt', 'Beginn'],
  ['endsAt', 'Ende'],
  ['registrationOpensAt', 'Anmeldung ab'],
  ['registrationClosesAt', 'Anmeldeschluss'],
] as const

export async function CourseEditor({
  req,
  user,
  course,
}: {
  req: PayloadRequest
  user: User
  course?: Course & { approved: number }
}) {
  const { defaultCurrency } = await req.payload.findGlobal({
    slug: 'course-settings',
    req,
    overrideAccess: true,
    select: { defaultCurrency: true },
  })
  const { docs } = await req.payload.find({
    collection: 'media',
    req,
    user,
    overrideAccess: false,
    depth: 0,
    where: { mimeType: { like: 'image/' } },
    pagination: false,
    sort: '-createdAt',
    select: { filename: true, alt: true, category: true, url: true },
  })
  const image = course?.featuredImage
  const save = submitCourse.bind(
    null,
    course ? { type: 'update', id: course.id, revision: course.revision } : { type: 'create' },
  )
  return (
    <section className="ff-card grid gap-6">
      <Link href={course ? '/manage/courses/' + course.id : '/manage/courses'}>Zurück</Link>
      <h2 className="text-2xl">{course ? 'Kurs bearbeiten' : 'Kurs anlegen'}</h2>
      <CourseForm action={save} label="Kurs speichern">
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            Titel
            <input name="title" className="ff-input" defaultValue={course?.title} required />
          </label>
          <label>
            Slug (leer für automatische Vergabe)
            <input name="slug" className="ff-input" defaultValue={course?.slug} />
          </label>
        </div>
        <label>
          Beschreibung
          <textarea
            className="ff-input"
            name="description"
            rows={5}
            defaultValue={course?.description}
            required
          />
        </label>
        <label>
          Ort
          <input name="location" className="ff-input" defaultValue={course?.location} required />
        </label>
        <MediaSelectField
          label="Kursbild (optional)"
          name="featuredImage"
          defaultValue={typeof image === 'number' ? image : image?.id}
          browseHref={getEditorialPermissions(user).canAccessMedia ? '/manage/media' : null}
          options={docs.map(({ id, filename, category, alt, url }) => ({
            id,
            category,
            alt,
            filename: filename ?? alt,
            url: url ?? null,
          }))}
        />
        <fieldset className="grid gap-4 md:grid-cols-2">
          <legend className="mb-3 text-lg">Termine · {getSiteTimeZone()}</legend>
          {dates.map(([name, label]) => (
            <label key={name}>
              {label}
              <input
                className="ff-input"
                type="datetime-local"
                step="1"
                name={name}
                defaultValue={courseTime(course?.[name])}
                required
              />
            </label>
          ))}
        </fieldset>
        <div className="grid gap-4 md:grid-cols-2">
          <label>
            Plätze
            <input
              className="ff-input"
              type="number"
              min={1}
              name="capacity"
              defaultValue={course?.capacity}
              required
            />
          </label>
          <label>
            Erinnerung in Tagen vor Beginn (optional)
            <input
              className="ff-input"
              type="number"
              min={1}
              max={60}
              name="reminderDaysBefore"
              defaultValue={course?.reminderDaysBefore ?? ''}
            />
          </label>
        </div>
        {course && course.approved > 0 && (
          <p>
            Bereits zugesagt · {course.approved}. Diese Zusagen bleiben auch bei weniger Plätzen
            bestehen.
          </p>
        )}
        <label className="grid-cols-[auto_1fr] items-center">
          <input
            type="checkbox"
            name="waitingListEnabled"
            defaultChecked={course?.waitingListEnabled ?? false}
          />
          Warteliste aktivieren
        </label>
        <div className="grid gap-4 md:grid-cols-3">
          <label>
            Preisart
            <select
              className="ff-input"
              name="pricingType"
              defaultValue={course?.pricingType ?? 'free'}
            >
              <option value="free">Kostenlos</option>
              <option value="paid">Kostenpflichtig</option>
            </select>
          </label>
          <label>
            Gebühr bei kostenpflichtigem Kurs
            <input
              className="ff-input"
              inputMode="decimal"
              name="feeAmount"
              placeholder="25,00"
              defaultValue={course?.feeAmountCents ? formatFee(course.feeAmountCents) : ''}
            />
          </label>
          <label>
            Währung
            <input
              className="ff-input"
              name="feeCurrency"
              maxLength={3}
              defaultValue={course?.feeCurrency ?? defaultCurrency ?? 'EUR'}
            />
          </label>
        </div>
        <label>
          Status
          <select className="ff-input" name="status" defaultValue={course?.status ?? 'draft'}>
            {Object.entries(statusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <p>Archivieren schließt den Kurs. Anmeldungen und Zahlungen bleiben erhalten.</p>
      </CourseForm>
    </section>
  )
}
