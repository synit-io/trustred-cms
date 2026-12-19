import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { APIError } from 'payload'

import { reviewRegistration } from '@/lib/trustred/courses/decisions'
import { allowedActions, resendTemplate } from '@/lib/trustred/courses/transitions'
import type { CourseRegistration } from '@/payload-types'
import { courseMutationContext } from '../context'
import { CourseForm } from '../CourseForm'

const labels = {
  approve: 'Zusagen',
  waitlist: 'Auf die Warteliste setzen',
  reject: 'Ablehnen',
  cancel: 'Stornieren',
  promote: 'Nachrücken lassen',
}

type Target = Pick<CourseRegistration, 'id' | 'status' | 'updatedAt'> & {
  courseId: number
  returnTo: string
}

async function submit(target: Target, resend: boolean, _previous: string, form: FormData) {
  'use server'
  const { req } = await courseMutationContext(true)
  const { returnTo } = target
  if (!/^\/manage\/courses\/(?:registrations(?:\/[1-9]\d*)?|waitlist)(?:\?[^#]*)?$/.test(returnTo))
    return 'Ungültiges Ziel.'
  try {
    await reviewRegistration(req, {
      ...target,
      action: resend ? 'resend' : String(form.get('decision')),
      adminMessage: String(form.get('adminMessage') ?? ''),
      internalNotes: String(form.get('internalNotes') ?? ''),
    })
  } catch (error) {
    if (error instanceof APIError && error.status < 500 && error.isPublic) return error.message
    return 'Änderung fehlgeschlagen. Bitte lade die Seite neu.'
  }
  revalidatePath('/manage/courses', 'layout')
  const url = new URL(returnTo, 'https://cms.invalid')
  url.searchParams.set('result', resend ? 'queued' : 'saved')
  redirect(url.pathname + url.search)
}

export function RegistrationActions({
  row,
  courseId,
  waitingListEnabled,
  returnTo,
}: {
  row: Pick<CourseRegistration, 'id' | 'status' | 'updatedAt'>
  courseId: number
  waitingListEnabled?: boolean | null
  returnTo: string
}) {
  const { id, status, updatedAt } = row
  const target = { id, courseId, status, updatedAt, returnTo }
  const choices = allowedActions(status).filter(
    (action) => action !== 'waitlist' || waitingListEnabled,
  )
  return (
    <>
      {choices.length > 0 && (
        <CourseForm action={submit.bind(null, target, false)} label="Entscheidung speichern">
          {status === 'submitted' && (
            <p>Eine manuelle Entscheidung beendet die E-Mail-Bestätigung.</p>
          )}
          <label>
            Entscheidung
            <select className="ff-input" name="decision" required defaultValue="">
              <option value="">Bitte auswählen</option>
              {choices.map((key) => (
                <option key={key} value={key}>
                  {labels[key]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Nachricht an die angemeldete Person
            <textarea className="ff-input" name="adminMessage" />
          </label>
          <label>
            Interne Notiz
            <textarea className="ff-input" name="internalNotes" />
          </label>
          <p>Leere Felder löschen die bisherige Nachricht oder Notiz.</p>
        </CourseForm>
      )}
      {resendTemplate(status) && (
        <CourseForm action={submit.bind(null, target, true)} label="E-Mail erneut vormerken">
          <p>Die aktuelle Statusnachricht wird erneut zum Versand vorgemerkt.</p>
        </CourseForm>
      )}
    </>
  )
}
