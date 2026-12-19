import type { PayloadRequest } from 'payload'
import type { Course, CourseRegistration } from '@/payload-types'
import { getPublicOrigin } from '../environment'
import { formatManageDateTime } from '../manage-format'

type Participant = Pick<
  CourseRegistration,
  'id' | 'firstName' | 'lastName' | 'email' | 'status' | 'waitingListPosition'
>
export type MailCourse = Pick<
  Course,
  | 'id'
  | 'title'
  | 'location'
  | 'startsAt'
  | 'endsAt'
  | 'registrationClosesAt'
  | 'reminderDaysBefore'
> &
  Partial<Pick<Course, 'status' | 'slug'>>
const copy = {
  double_opt_in_confirmation: [
    'Bitte E-Mail-Adresse bestätigen',
    'Anmeldung bestätigen',
    'bitte bestätige deine E-Mail-Adresse, damit wir deine Kursanmeldung weiterverarbeiten können.',
    'Prüfe bitte alle Kursdaten noch einmal vor der Bestätigung. Wenn du diese Anmeldung nicht selbst gestartet hast, kannst du diese Nachricht ignorieren.',
  ],
  registration_received: [
    'Eingang deiner Anmeldung',
    'Anmeldung eingegangen',
    'deine Anmeldung ist bei uns eingegangen.',
    'Dies ist noch keine Platzzusage. Du erhältst weitere Informationen per E-Mail, sobald es für deine Anmeldung etwas Neues gibt.',
  ],
  waitlisted: [
    'Warteliste',
    'Du stehst auf der Warteliste',
    'aktuell bist du auf der Warteliste eingetragen.',
    'Sobald ein Platz frei wird oder sich dein Status ändert, melden wir uns automatisch. Bitte prüfe dein E-Mail-Postfach regelmäßig.',
  ],
  approved: [
    'Zusage',
    'Teilnahme bestätigt',
    'deine Teilnahme wurde bestätigt.',
    'Bitte plane den Termin verbindlich ein und informiere uns frühzeitig, falls du doch verhindert bist.',
  ],
  rejected: [
    'Rückmeldung zur Anmeldung',
    'Anmeldung konnte nicht bestätigt werden',
    'deine Anmeldung wurde leider abgelehnt.',
    'Wenn du Rückfragen hast oder an einem späteren Termin teilnehmen möchtest, melde dich bitte direkt bei uns.',
  ],
  promoted: [
    'Nachgerückt',
    'Du bist nachgerückt',
    'du bist von der Warteliste in die Teilnehmerliste nachgerückt.',
    'Dein Platz ist jetzt bestätigt. Bitte prüfe die Kursdaten noch einmal sorgfältig.',
  ],
  cancelled: [
    'Anmeldung storniert',
    'Anmeldung storniert',
    'deine Anmeldung wurde storniert.',
    'Falls dies nicht deinem Wunsch entspricht, nimm bitte Kontakt mit uns auf.',
  ],
  course_reminder: [
    'Erinnerung',
    'Kurserinnerung',
    'dein Kurs startet bald.',
    'Bitte prüfe Ort und Uhrzeit noch einmal rechtzeitig vor dem Termin. Falls du doch verhindert bist, gib uns bitte so früh wie möglich Bescheid.',
  ],
  course_cancelled: [
    'Kurs abgesagt',
    'Kurs wurde abgesagt',
    'der gebuchte Kurs wurde leider abgesagt.',
    'Bitte nimm bei Rückfragen direkt Kontakt mit uns auf. Falls es einen Ersatztermin gibt, informieren wir dich separat.',
  ],
  course_critical_update: [
    'Aktualisierung zum Kurs',
    'Wichtige Kursänderung',
    'es gibt wichtige Änderungen zu deinem Kurs.',
    'Bitte prüfe die aktualisierten Kursdaten sorgfältig, damit du zum richtigen Zeitpunkt am richtigen Ort erscheinst.',
  ],
} as const

function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

export async function mailBrand(req: PayloadRequest) {
  const { siteName, contact, theme } = await req.payload.findGlobal({
    slug: 'site-settings',
    select: { siteName: true, contact: { email: true }, theme: { brandColor: true } },
    req,
    overrideAccess: true,
  })
  const color = theme?.brandColor ?? ''
  return {
    siteName,
    email: contact?.email,
    color: /^#[0-9a-f]{6}$/i.test(color) ? color : '#871d33',
  }
}

type Options = { link?: string; message?: string | null; changes?: unknown }

export function renderCourseMail(
  brand: Awaited<ReturnType<typeof mailBrand>>,
  event: keyof typeof copy | 'admin_new_registration',
  participant: Participant,
  course: MailCourse,
  options: Options = {},
) {
  const name = participant.firstName + ' ' + participant.lastName
  const lines: string[] = []
  let subject: string
  let title: string
  if (event === 'admin_new_registration') {
    title = 'Neue Anmeldung für ' + course.title
    subject = 'Neue Anmeldung: ' + name
    lines.push('Name: ' + name, 'E-Mail: ' + participant.email, 'Status: ' + participant.status)
  } else {
    const [prefix, heading, intro, note] = copy[event]
    subject = prefix + ': ' + course.title + (event === 'course_reminder' ? ' startet bald' : '')
    title = heading
    lines.push('Hallo ' + name + ', ' + intro)
    if (event === 'waitlisted' && participant.waitingListPosition)
      lines.push('Deine Position: ' + participant.waitingListPosition)
    if (event === 'course_reminder' && course.reminderDaysBefore)
      lines.push(
        'Diese Erinnerung wurde ' +
          course.reminderDaysBefore +
          (course.reminderDaysBefore === 1 ? ' Tag' : ' Tage') +
          ' vor Kursbeginn geplant.',
      )
    lines.push(
      'Kurs: ' + course.title,
      'Ort: ' + course.location,
      'Beginn: ' + formatManageDateTime(course.startsAt),
      'Ende: ' + formatManageDateTime(course.endsAt),
      'Anmeldung bis: ' +
        (course.registrationClosesAt
          ? formatManageDateTime(course.registrationClosesAt)
          : 'Nicht angegeben'),
      note,
    )
    if (
      event === 'course_critical_update' &&
      options.changes &&
      typeof options.changes === 'object'
    ) {
      for (const [key, label] of [
        ['location', 'Ort'],
        ['startsAt', 'Beginn'],
        ['endsAt', 'Ende'],
      ]) {
        const change: unknown = Reflect.get(options.changes, key)
        if (
          !change ||
          typeof change !== 'object' ||
          !('before' in change) ||
          !('after' in change) ||
          typeof change.before !== 'string' ||
          typeof change.after !== 'string'
        )
          continue
        const format = (value: string) => (key === 'location' ? value : formatManageDateTime(value))
        lines.push(label + ': ' + format(change.before) + ' -> ' + format(change.after))
      }
    }
    if (options.message?.trim())
      lines.push('Zusätzliche Nachricht vom Team: ' + options.message.trim())
  }
  lines.push(brand.siteName)
  if (brand.email) lines.push('Kontakt: ' + brand.email)
  const target =
    event === 'admin_new_registration'
      ? '/manage/courses/registrations/' + participant.id
      : course.status === 'active' && course.slug
        ? '/kurse/' + encodeURIComponent(course.slug)
        : '/kurse'
  const url = getPublicOrigin() + target
  const label = event === 'admin_new_registration' ? 'Anmeldung prüfen' : 'Zum Kursangebot'
  const link = event === 'double_opt_in_confirmation' ? options.link : undefined
  return {
    subject: subject.replace(/[\r\n]/g, ' '),
    text: [
      title,
      ...lines,
      label + ': ' + url,
      ...(link ? ['E-Mail-Adresse bestätigen', link] : []),
    ].join('\n'),
    html:
      '<!doctype html><html lang="de"><body style="font:16px/1.5 Arial,sans-serif;color:#262626">' +
      '<main style="max-width:640px;margin:auto;padding:24px;border-top:4px solid ' +
      brand.color +
      '"><strong style="color:' +
      brand.color +
      '">' +
      escape(brand.siteName) +
      '</strong><h1>' +
      escape(title) +
      '</h1>' +
      lines.map((line) => '<p>' + escape(line).replaceAll('\n', '<br>') + '</p>').join('') +
      '<p><a href="' +
      escape(url) +
      '">' +
      label +
      '</a></p>' +
      (link ? '<p><a href="' + escape(link) + '">E-Mail-Adresse bestätigen</a></p>' : '') +
      '</main></body></html>',
  }
}

export function reminderEventKey(course: MailCourse, registration: Pick<CourseRegistration, 'id'>) {
  return [
    'course_reminder',
    course.id,
    course.startsAt,
    course.reminderDaysBefore,
    registration.id,
  ].join(':')
}

export async function renderReminder(
  req: PayloadRequest,
  registration: Participant,
  course: MailCourse,
) {
  return renderCourseMail(await mailBrand(req), 'course_reminder', registration, course)
}
