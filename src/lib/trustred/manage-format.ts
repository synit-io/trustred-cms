import { getSiteTimeZone } from '@/lib/trustred/time'

/** Formats a stored timestamp for the management views in the site time zone. */
export function formatManageDateTime(value: unknown) {
  if (!value) return 'Unbekannt'

  const date = new Date(String(value))

  if (Number.isNaN(date.getTime())) return String(value)

  return new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: getSiteTimeZone(),
  }).format(date)
}
