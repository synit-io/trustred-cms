import { getPayloadClient } from './cms'
import { getSiteTimeZone, parseSiteDateTime } from './time'
import { resolvePublicSlug } from './slugify'
import type { Where } from 'payload'

export type ArchiveQuery = Record<string, string | string[] | undefined>
export function archivePageNumber(value: ArchiveQuery['seite']) {
  return typeof value === 'string' && /^[1-9]\d{0,6}$/.test(value) ? Number(value) : 1
}

export async function postArchive(query: ArchiveQuery, limit = 12) {
  const payload = await getPayloadClient()
  const page = archivePageNumber(query.seite)
  const [result, summary] = await Promise.all([
    payload.find({
      collection: 'posts',
      overrideAccess: false,
      sort: ['-publishedAt', '-createdAt', 'id'],
      page,
      limit,
    }),
    payload.find({
      collection: 'posts',
      overrideAccess: false,
      depth: 0,
      pagination: false,
      select: { category: true },
    }),
  ])
  const counts: Record<string, number> = {}
  for (const post of summary.docs) counts[post.category] = (counts[post.category] ?? 0) + 1
  return {
    page,
    totalPages: result.totalPages,
    counts,
    docs: result.docs.map((post) => ({ ...post, slug: resolvePublicSlug(post.slug, post.title) })),
  }
}

export async function equipmentArchive(query: ArchiveQuery, limit = 12) {
  const payload = await getPayloadClient()
  const page = archivePageNumber(query.seite)
  const result = await payload.find({
    collection: 'equipment',
    overrideAccess: false,
    sort: ['name', 'id'],
    page,
    limit,
  })
  return {
    page,
    totalPages: result.totalPages,
    docs: result.docs.map((item) => ({ ...item, slug: resolvePublicSlug(item.slug, item.name) })),
  }
}

export async function operationArchive(query: ArchiveQuery, limit = 25) {
  const payload = await getPayloadClient()
  const page = archivePageNumber(query.seite)
  const summary = await payload.find({
    collection: 'operations',
    overrideAccess: false,
    depth: 0,
    pagination: false,
    select: { startedAt: true, category: true },
  })
  const formatter = new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: getSiteTimeZone() })
  const years = Array.from(
    new Set(summary.docs.map((item) => formatter.format(new Date(item.startedAt)))),
  )
    .sort()
    .reverse()
  const categories = Array.from(new Set(summary.docs.map((item) => item.category))).sort()
  const year = years.find((y) => y === query.jahr)
  const category = categories.find((c) => c === query.art)
  const where: Where = {}
  if (year)
    where.startedAt = {
      greater_than_equal: parseSiteDateTime(year + '-01-01T00:00'),
      less_than: parseSiteDateTime(Number(year) + 1 + '-01-01T00:00'),
    }
  if (category) where.category = { equals: category }
  const result = await payload.find({
    collection: 'operations',
    overrideAccess: false,
    where,
    sort: ['-startedAt', 'id'],
    page,
    limit,
  })
  return {
    page,
    totalPages: result.totalPages,
    total: result.totalDocs,
    docs: result.docs,
    year,
    category,
    years,
    categories,
    summary: summary.docs,
  }
}
