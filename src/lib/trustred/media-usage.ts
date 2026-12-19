import { trustredRoles, userHasRole } from '@/access/hasRole'
import type { User } from '@/payload-types'
import type { Payload, PayloadRequest } from 'payload'

export type MediaUsage = { href: string; label: string; source: string }

type UsageQuery = {
  collection: 'crew' | 'equipment' | 'events' | 'operations' | 'pages' | 'posts'
  draft?: boolean
  field: string
  href: (id: number | string) => string
  labelField: 'name' | 'operationNumber' | 'title'
  source: string
}

/**
 * Every place that can point at a media document. Querying these paths directly
 * replaces walking whole collections on each media list load.
 */
const usageQueries: UsageQuery[] = [
  {
    collection: 'pages',
    draft: true,
    field: 'layout.heroImage',
    href: (id) => `/manage/content/pages/${id}`,
    labelField: 'title',
    source: 'Seite',
  },
  {
    collection: 'pages',
    draft: true,
    field: 'meta.image',
    href: (id) => `/manage/content/pages/${id}`,
    labelField: 'title',
    source: 'Seite',
  },
  {
    collection: 'posts',
    draft: true,
    field: 'featuredImage',
    href: (id) => `/manage/content/posts/${id}`,
    labelField: 'title',
    source: 'Aktuelles',
  },
  {
    collection: 'posts',
    draft: true,
    field: 'meta.image',
    href: (id) => `/manage/content/posts/${id}`,
    labelField: 'title',
    source: 'Aktuelles',
  },
  {
    collection: 'events',
    field: 'featuredImage',
    href: (id) => `/manage/content/events/${id}`,
    labelField: 'title',
    source: 'Termin',
  },
  {
    collection: 'events',
    field: 'meta.image',
    href: (id) => `/manage/content/events/${id}`,
    labelField: 'title',
    source: 'Termin',
  },
  {
    collection: 'operations',
    field: 'featuredImage',
    href: (id) => `/manage/content/operations/${id}`,
    labelField: 'operationNumber',
    source: 'Einsatz',
  },
  {
    collection: 'crew',
    field: 'portrait',
    href: (id) => `/manage/content/crew/${id}`,
    labelField: 'name',
    source: 'Crew',
  },
  {
    collection: 'equipment',
    field: 'heroImage',
    href: (id) => `/manage/content/equipment/${id}`,
    labelField: 'name',
    source: 'Technik',
  },
  {
    collection: 'equipment',
    field: 'compartments.image',
    href: (id) => `/manage/content/equipment/${id}`,
    labelField: 'name',
    source: 'Technik',
  },
  {
    collection: 'equipment',
    field: 'meta.image',
    href: (id) => `/manage/content/equipment/${id}`,
    labelField: 'name',
    source: 'Technik',
  },
]

type UsageMatch = { docs: Array<Record<string, unknown>>; query: UsageQuery }

function referenceMatches(value: unknown, mediaId: number) {
  if (typeof value === 'number') return value === mediaId
  return Boolean(
    value && typeof value === 'object' && 'id' in value && Number(value.id) === mediaId,
  )
}

export async function getMediaUsage(
  payload: Payload,
  mediaId: number,
  req?: PayloadRequest,
  viewer?: User,
) {
  /**
   * Draft-enabled collections are queried twice: a newer draft can already have
   * dropped the image while the published version still serves it.
   */
  async function findMatches(query: UsageQuery, draft?: boolean): Promise<UsageMatch> {
    const result = await payload.find({
      collection: query.collection,
      depth: 0,
      draft,
      pagination: false,
      overrideAccess: true,
      req,
      select: { id: true, [query.labelField]: true } as never,
      where: {
        [query.field]: {
          equals: mediaId,
        },
      },
    })

    return { docs: result.docs as unknown as Array<Record<string, unknown>>, query }
  }

  const [settings, courses, ...matches] = await Promise.all([
    payload.findGlobal({ slug: 'site-settings', depth: 0, overrideAccess: true, req }),
    payload.count({
      collection: 'courses',
      where: { featuredImage: { equals: mediaId } },
      overrideAccess: true,
      req,
    }),
    ...usageQueries.flatMap((query) =>
      query.draft
        ? [findMatches(query, true), findMatches(query, false)]
        : [findMatches(query, query.draft)],
    ),
  ])

  const usage: MediaUsage[] = []

  if (
    referenceMatches(settings.theme?.logo, mediaId) ||
    referenceMatches(settings.meta?.image, mediaId)
  ) {
    usage.push({ href: '/manage/settings', label: settings.siteName, source: 'Einstellungen' })
  }

  for (const { docs, query } of matches) {
    for (const doc of docs) {
      usage.push({
        href: query.href(doc.id as number | string),
        label: String(doc[query.labelField] ?? `#${doc.id}`),
        source: query.source,
      })
    }
  }

  const unique = [...new Map(usage.map((item) => [item.href, item])).values()]
  // Preserve counts without passing private titles or identifiers to the library.
  for (let i = 0; i < courses.totalDocs; i++)
    unique.push({ source: 'Kurs', href: '', label: 'Geschützter Verweis' })
  return unique.map((item) => {
    if (!viewer || !item.href) return item
    const roles =
      item.href === '/manage/settings'
        ? trustredRoles.settings
        : /\/(operations|events)\//.test(item.href)
          ? trustredRoles.operations
          : trustredRoles.content
    return userHasRole(viewer, roles)
      ? item
      : { label: 'Geschützter Verweis', href: '', source: 'Inhalt' }
  })
}
