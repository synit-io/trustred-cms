import { CoursePageFallback } from '../CoursePageFallback'
import { getPayloadClient } from '@/lib/trustred/cms'
import { getCourseMode } from '@/lib/trustred/courses/settings'
import { IntakeForm } from '../IntakeForm'

export default async function ConfirmationPage() {
  if ((await getCourseMode(await getPayloadClient())) === 'disabled')
    return <CoursePageFallback path="kurse/bestaetigen" />
  return (
    <>
      <h1 className="text-3xl">Anmeldung bestätigen</h1>
      <p>Bestätige deine E-Mail-Adresse, damit wir deine Anmeldung prüfen können.</p>
      <IntakeForm action="confirm" label="Anmeldung bestätigen" />
    </>
  )
}
