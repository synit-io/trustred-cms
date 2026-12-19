import type { Payload } from 'payload'
import { getCourseMode } from './settings'

export async function coursePickerOptions(payload: Payload, { includePast = false } = {}) {
  if ((await getCourseMode(payload)) === 'disabled') return null
  const result = await payload.find({
    collection: 'courses',
    overrideAccess: true,
    depth: 0,
    pagination: false,
    where: {
      status: { equals: 'active' },
      ...(includePast ? {} : { startsAt: { greater_than: new Date().toISOString() } }),
    },
    sort: ['startsAt', 'id'],
    select: { title: true, startsAt: true },
  })
  return result.docs
}
