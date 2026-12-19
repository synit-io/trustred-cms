import { isCourseDemo } from '@/lib/trustred/courses/demo'
import { getPublicCourse } from '@/lib/trustred/courses/public'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { createPublicMetadata } from '@/lib/trustred/metadata'
import { CoursePageFallback } from '../../CoursePageFallback'
import { getPayloadClient, getPageBySlug, getSiteSettings } from '@/lib/trustred/cms'
import { registrationFields } from '@/lib/trustred/courses/intake'
import { CourseFacts } from '@/components/trustred/CourseCards'
import { IntakeForm } from '../../IntakeForm'

const fields = [
  ['firstName', 'Vorname', 'given-name'],
  ['lastName', 'Nachname', 'family-name'],
  ['street', 'Straße', 'address-line1'],
  ['houseNumber', 'Hausnummer', 'address-line2'],
  ['postalCode', 'Postleitzahl', 'postal-code'],
  ['city', 'Ort', 'address-level2'],
  ['email', 'E-Mail-Adresse', 'email'],
  ['phone', 'Telefon (optional)', 'tel'],
] as const

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ submittedForm?: string }>
}

export async function generateMetadata({ params }: Props) {
  const page = await getPageBySlug('kurse/' + (await params).slug + '/anmeldung')
  return createPublicMetadata(
    page ?? { title: 'Kursanmeldung' },
    (await getSiteSettings()).siteName,
  )
}

export default async function RegistrationPage({ params, searchParams }: Props) {
  const { slug } = await params
  const path = 'kurse/' + slug + '/anmeldung'
  if (await getPageBySlug(path))
    return <CoursePageFallback path={path} submittedForm={(await searchParams).submittedForm} />
  const course = await getPublicCourse(await getPayloadClient(), slug)
  if (!course) notFound()
  const { price, canRegister } = course
  const privacy = canRegister && !isCourseDemo() && (await getPageBySlug('datenschutz'))
  return (
    <>
      <Link href={'/kurse/' + slug} className="underline">
        Zurück zum Kurs
      </Link>
      <h1 className="text-3xl [overflow-wrap:anywhere]">Anmeldung · {course.title}</h1>
      <CourseFacts course={course} />
      {canRegister && (privacy || isCourseDemo()) && (
        <IntakeForm
          simulated={isCourseDemo()}
          action={price ? 'paypal' : 'create'}
          label={
            price
              ? isCourseDemo()
                ? 'Zahlung simulieren'
                : 'Weiter zu PayPal'
              : 'Anmeldung absenden'
          }
        >
          {price && (
            <>
              <p>
                {!isCourseDemo() && 'PayPal-Sandbox – nur Testzahlungen. '}
                Kursgebühr ·{' '}
                {(price.amountCents / 100).toLocaleString('de-DE', { minimumFractionDigits: 2 })}{' '}
                {price.currency}. Die Zahlung ist keine Platzzusage.
              </p>
              <input name="amountCents" type="hidden" value={price.amountCents} />
              <input name="currency" type="hidden" value={price.currency} />
            </>
          )}
          {course.remaining === 0 && (
            <p>Alle Plätze sind belegt. Deine Anmeldung kommt auf die Warteliste.</p>
          )}
          <input name="courseId" type="hidden" value={course.id} />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {fields.map(([name, label, autocomplete]) => (
              <label key={name} className="grid-cols-1">
                {label}
                <input
                  className="ff-input"
                  name={name}
                  type={name === 'email' ? 'email' : name === 'phone' ? 'tel' : 'text'}
                  maxLength={registrationFields[name]}
                  autoComplete={autocomplete}
                  required={name !== 'phone'}
                />
              </label>
            ))}
          </div>
          <input type="hidden" name="disclosureVersion" value={course.disclosureVersion} />
          {isCourseDemo() && <p>Demo – bitte ausschließlich erfundene Daten verwenden.</p>}
          {privacy && (
            <Link className="underline" href="/datenschutz">
              Datenschutzerklärung
            </Link>
          )}
          <label className="grid-cols-[auto_1fr] items-center">
            <input type="checkbox" name="consentAccepted" required />
            Ich willige in die Verarbeitung meiner Angaben zur Durchführung des Kurses ein.
          </label>
        </IntakeForm>
      )}
      <Link href={'/kurse/bestaetigung-erneut-senden?courseId=' + course.id}>
        Bestätigungslink erneut anfordern
      </Link>
    </>
  )
}
