import { APIError } from 'payload'

import type { Course } from '@/payload-types'
import { toPublicSlug } from '../slugify'
import { getDateTimeParts } from '../time'

function localTime(epoch: number, zone: string) {
  const { year, month, day, hour, minute, second } = getDateTimeParts(new Date(epoch), zone)
  return `${year}-${month}-${day}T${hour}:${minute}:${second}`
}

// Test both offsets around a transition, including half-hour clock changes.
// A skipped wall time has no match and a repeated one has two.
export function parseCourseDateTime(input: string, zone: string) {
  const invalid = 'Ungültiges Datum oder durch die Zeitumstellung mehrdeutige Uhrzeit.'
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/.test(input)) {
    throw new APIError(invalid, 400)
  }
  const wall = input.length === 16 ? input + ':00' : input
  const naive = Date.parse(wall + 'Z')
  if (!Number.isFinite(naive)) throw new APIError(invalid, 400)

  const matches = new Set<number>()
  for (const hours of [-36, 0, 36]) {
    const sample = naive + hours * 3_600_000
    const offset = Date.parse(localTime(sample, zone) + 'Z') - sample
    const candidate = naive - offset
    if (localTime(candidate, zone) === wall) matches.add(candidate)
  }
  if (matches.size !== 1) throw new APIError(invalid, 400)
  return new Date([...matches][0]).toISOString()
}

function calendarDate(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z')
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) {
    throw new APIError('Ungültiges Kalenderdatum.', 400)
  }
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function courseReminderDate(
  course: Pick<Course, 'startsAt' | 'reminderDaysBefore'>,
  zone: string,
) {
  if (!course.reminderDaysBefore) return null
  const day = localTime(Date.parse(course.startsAt), zone).slice(0, 10)
  return calendarDate(day, -course.reminderDaysBefore)
}

export function courseDateRange(from: string, to: string, zone: string) {
  if (from && to && from > to) throw new APIError('Ungültiger Zeitraum.', 400)
  return {
    ...(from && {
      greater_than_equal: parseCourseDateTime(calendarDate(from, 0) + 'T00:00', zone),
    }),
    ...(to && { less_than: parseCourseDateTime(calendarDate(to, 1) + 'T00:00', zone) }),
  }
}

export function isCourseRegistrationOpen(
  course: Pick<Course, 'status' | 'startsAt' | 'registrationOpensAt' | 'registrationClosesAt'>,
  now = Date.now(),
) {
  return (
    course.status === 'active' &&
    now < Date.parse(course.startsAt) &&
    (course.registrationOpensAt == null || now >= Date.parse(course.registrationOpensAt)) &&
    (course.registrationClosesAt == null || now <= Date.parse(course.registrationClosesAt))
  )
}

function positiveInteger(value: string, message: string, max = Number.MAX_SAFE_INTEGER) {
  const number = Number(value)
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1 || number > max) {
    throw new APIError(message, 400)
  }
  return number
}

function feeInCents(value: string) {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/.exec(value)
  const message = 'Bitte eine positive Kursgebühr mit höchstens zwei Nachkommastellen eingeben.'
  if (!match) throw new APIError(message, 400)
  return positiveInteger(match[1] + (match[2] ?? '').padEnd(2, '0'), message)
}

export const reservedCourseSlugs = [
  'aktion',
  'bestaetigen',
  'bestaetigung-erneut-senden',
  'zahlung',
  'paypal',
]

export function validateCourse(form: FormData, zone: string) {
  const text = (field: string) => {
    const value = form.get(field)
    if (value !== null && typeof value !== 'string') throw new APIError('Ungültige Eingabe.', 400)
    return value?.trim() ?? ''
  }
  const title = text('title')
  const description = text('description')
  const location = text('location')
  const slug = toPublicSlug(text('slug') || title)
  if (!title || !description || !location || !slug) {
    throw new APIError('Titel, gültiger URL-Name, Beschreibung und Ort sind erforderlich.', 400)
  }
  if (reservedCourseSlugs.includes(slug)) {
    throw new APIError('Dieser Slug ist für die Kursanmeldung reserviert.', 400)
  }
  // Preserve the source byte limits for text copied into notices and audit records.
  const encoder = new TextEncoder()
  if (encoder.encode(title).length > 1024 || encoder.encode(location).length > 2048) {
    throw new APIError('Bitte kürze den Kurstitel (max. 1 KiB) oder den Ort (max. 2 KiB).', 400)
  }
  const status = text('status') || 'draft'
  if (status !== 'draft' && status !== 'active' && status !== 'archived') {
    throw new APIError('Ungültiger Kursstatus.', 400)
  }
  const startsAt = parseCourseDateTime(text('startsAt'), zone)
  const endsAt = parseCourseDateTime(text('endsAt'), zone)
  const registrationOpensAt = parseCourseDateTime(text('registrationOpensAt'), zone)
  const registrationClosesAt = parseCourseDateTime(text('registrationClosesAt'), zone)
  if (endsAt <= startsAt) throw new APIError('Das Kursende muss nach dem Beginn liegen.', 400)
  if (registrationOpensAt >= registrationClosesAt || registrationClosesAt > startsAt) {
    throw new APIError(
      'Der Anmeldeschluss muss nach dem Anmeldestart und spätestens bei Kursbeginn liegen.',
      400,
    )
  }

  const pricingType = text('pricingType') || 'free'
  if (pricingType !== 'free' && pricingType !== 'paid')
    throw new APIError('Ungültiger Preistyp.', 400)
  const feeCurrency = pricingType === 'paid' ? text('feeCurrency') || 'EUR' : null
  if (feeCurrency && !/^[a-zA-Z]{3}$/.test(feeCurrency)) {
    throw new APIError('Bitte einen dreistelligen Währungscode eingeben.', 400)
  }
  const reminder = text('reminderDaysBefore')
  const image = text('featuredImage')
  const data = {
    title,
    description,
    location,
    slug,
    status,
    startsAt,
    endsAt,
    registrationOpensAt,
    registrationClosesAt,
    capacity: positiveInteger(
      text('capacity'),
      'Bitte eine ganze Zahl ab 1 als Kapazität eingeben.',
    ),
    waitingListEnabled: text('waitingListEnabled') === 'on',
    reminderDaysBefore: reminder
      ? positiveInteger(reminder, 'Bitte 1 bis 60 Erinnerungstage eingeben.', 60)
      : null,
    featuredImage: image ? positiveInteger(image, 'Ungültiges Kursbild.') : null,
    pricingType,
    feeCurrency: feeCurrency?.toUpperCase() ?? null,
    feeAmountCents: pricingType === 'paid' ? feeInCents(text('feeAmount')) : null,
  } as const
  if (encoder.encode(JSON.stringify(data)).length > 24 * 1024) {
    throw new APIError('Bitte kürze die Kurstexte (max. 24 KiB).', 400)
  }
  return data
}
