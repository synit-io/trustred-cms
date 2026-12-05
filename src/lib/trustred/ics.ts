import type { Event as PayloadEvent } from '@/payload-types'
import { getSiteTimeZone } from '@/lib/trustred/time'

function formatIcsDate(value: Date) {
  return value
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z')
}

function escapeIcsText(value: string) {
  // RFC 5545 escaping: backslash first, then the line breaks and separators.
  // Normalising CR and CRLF before escaping keeps a bare CR from reaching the file.
  return value
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;')
}

/** Fold content lines at 75 UTF-8 octets with a single leading space (RFC 5545 3.1). */
function foldIcsLine(line: string) {
  if (Buffer.byteLength(line, 'utf8') <= 75) {
    return line
  }

  const chunks: string[] = []
  let current = ''

  for (const character of line) {
    const candidate = `${current}${character}`
    if (Buffer.byteLength(candidate, 'utf8') > 74) {
      chunks.push(current)
      current = character
    } else {
      current = candidate
    }
  }

  if (current) {
    chunks.push(current)
  }

  return chunks.join('\r\n ')
}

export function createEventIcs(event: PayloadEvent) {
  const startsAt = new Date(event.startsAt)
  const requestedEnd = event.endsAt ? new Date(event.endsAt) : null
  const endsAt =
    requestedEnd && requestedEnd.getTime() > startsAt.getTime()
      ? requestedEnd
      : new Date(startsAt.getTime() + 2 * 60 * 60 * 1000)
  const stamp = new Date()

  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Trustred CMS//Events//DE',
    'CALSCALE:GREGORIAN',
    `X-WR-TIMEZONE:${getSiteTimeZone()}`,
    'BEGIN:VEVENT',
    `UID:event-${event.id}@trustred-cms`,
    `DTSTAMP:${formatIcsDate(stamp)}`,
    `DTSTART:${formatIcsDate(startsAt)}`,
    `DTEND:${formatIcsDate(endsAt)}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.summary)}`,
    `LOCATION:${escapeIcsText(event.location)}`,
    'END:VEVENT',
    'END:VCALENDAR',
  ]
    .map(foldIcsLine)
    .join('\r\n')
}
