import { getCourseMode } from '@/lib/trustred/courses/settings'
import { cache } from 'react'

import { getPayload, type Where } from 'payload'

import configPromise from '@/payload.config'
import { type PublicEvent, withEventActions } from '@/lib/trustred/courses/event-actions'
import { defaultSiteSettings } from '@/lib/trustred/defaults'
import { parseOperationIdParam } from '@/lib/trustred/operations'
import { normalizePublicPath, resolvePublicSlug, toPublicSlug } from '@/lib/trustred/slugify'
import { getBuiltInWarningPresets, normalizeWarningPresets } from '@/lib/trustred/warning-presets'
import type {
  Crew,
  Equipment,
  Event as PayloadEvent,
  Faq,
  Operation,
  Page,
  Post,
  WarningPreset,
} from '@/payload-types'

type FeedSource = 'crew' | 'equipment' | 'events' | 'faqs' | 'operations' | 'posts'

const pageDepth = 1

/** `/team/12abc` must be a miss, not crew member 12. */
function parseStrictNumericId(value: number | string) {
  const normalized = String(value ?? '').trim()
  if (!/^\d+$/.test(normalized)) {
    return null
  }

  return Number(normalized)
}

function withResolvedPageSlug(page: Page) {
  return {
    ...page,
    slug: resolvePublicSlug(page.slug, page.title),
  }
}

function withResolvedPostSlug(post: Post) {
  return {
    ...post,
    slug: resolvePublicSlug(post.slug, post.title),
  }
}

function withResolvedEventSlug(event: PayloadEvent) {
  return {
    ...event,
    slug: resolvePublicSlug(event.slug, event.title),
  }
}

function withResolvedEquipmentSlug(item: Equipment) {
  return {
    ...item,
    slug: resolvePublicSlug(item.slug, item.name),
  }
}

export function getPagePath(page: Pick<Page, 'breadcrumbs' | 'slug' | 'title'>) {
  const breadcrumbUrl = page.breadcrumbs?.[page.breadcrumbs.length - 1]?.url
  if (breadcrumbUrl) {
    return normalizePublicPath(breadcrumbUrl)
  }

  const publicSlug = resolvePublicSlug(page.slug, String(page.title ?? ''))
  return publicSlug === 'home' ? '/' : normalizePublicPath(`/${publicSlug}`)
}

function sameNormalizedSlug(left?: string | null, right?: string | null) {
  return toPublicSlug(String(left ?? '')) === toPublicSlug(String(right ?? ''))
}

async function getNavigationItems(payload: Awaited<ReturnType<typeof getPayloadClient>>) {
  const result = await payload.find({
    collection: 'pages',
    depth: 0,
    pagination: false,
    overrideAccess: false,
    select: {
      breadcrumbs: true,
      navigationLabel: true,
      navigationOrder: true,
      showInNavigation: true,
      slug: true,
      title: true,
    },
    sort: 'navigationOrder',
    where: {
      and: [
        { showInNavigation: { not_equals: false } },
        {
          or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
        },
      ],
    },
  })

  const navigation = (result.docs as Page[])
    .map((page) => withResolvedPageSlug(page))
    .filter((page) => page.showInNavigation !== false)
    .slice()
    .sort((left, right) => {
      const leftOrder = Number(left.navigationOrder ?? 999)
      const rightOrder = Number(right.navigationOrder ?? 999)
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder
      }

      return String(left.title ?? '').localeCompare(String(right.title ?? ''), 'de')
    })
    .map((page) => ({
      href: getPagePath(page),
      label: String(page.navigationLabel ?? page.title ?? page.slug),
    }))
  if (
    !navigation.some(({ href }) => href === '/kurse') &&
    (await getCourseMode(payload)) !== 'disabled'
  )
    navigation.push({ href: '/kurse', label: 'Kurse' })
  return navigation
}

async function getLegalLinks(payload: Awaited<ReturnType<typeof getPayloadClient>>) {
  const { docs } = await payload.find({
    collection: 'pages',
    depth: 0,
    overrideAccess: false,
    limit: 2,
    where: { slug: { in: ['impressum', 'datenschutz'] }, _status: { equals: 'published' } },
    select: { title: true, slug: true, breadcrumbs: true },
  })
  return docs
    .map((page) => ({ href: getPagePath(page), label: page.title }))
    .filter(({ href }) => href === '/impressum' || href === '/datenschutz')
}

export const getPayloadClient = cache(async () => {
  const config = await configPromise
  return getPayload({ config })
})

export const getSiteSettings = cache(async () => {
  const payload = await getPayloadClient()
  const [settings, navigation, legalLinks] = await Promise.all([
    payload.findGlobal({
      slug: 'site-settings',
      overrideAccess: false,
    }),
    getNavigationItems(payload),
    getLegalLinks(payload),
  ])

  return {
    ...defaultSiteSettings,
    ...settings,
    navigation,
    legalLinks,
    announcement: {
      ...defaultSiteSettings.announcement,
      ...settings.announcement,
    },
    contact: {
      ...defaultSiteSettings.contact,
      ...settings.contact,
    },
    joinButton: {
      ...defaultSiteSettings.joinButton,
      ...settings.joinButton,
    },
    legal: {
      ...defaultSiteSettings.legal,
      ...settings.legal,
    },
    theme: {
      ...defaultSiteSettings.theme,
      ...settings.theme,
    },
  }
})

export const getWarningSettings = cache(async () => {
  const builtIn = getBuiltInWarningPresets()

  try {
    const payload = await getPayloadClient()
    const presets = await payload.find({
      collection: 'warning-presets',
      pagination: false,
      overrideAccess: false,
      sort: 'label',
    })

    const byKey = new Map<string, WarningPreset>()
    for (const preset of builtIn) {
      byKey.set(preset.key, preset as WarningPreset)
    }
    for (const preset of presets.docs as WarningPreset[]) {
      byKey.set(preset.key, preset)
    }

    // Stored presets win, but a custom entry can never hide the built-ins.
    return normalizeWarningPresets([...byKey.values()])
  } catch {
    return builtIn
  }
})

export const getPageBySlug = cache(async (slug: string) => {
  const normalizedPath = slug === 'home' ? '/' : normalizePublicPath(slug)
  const pathSegments = normalizedPath.split('/').filter(Boolean)
  const lastSegment = pathSegments[pathSegments.length - 1] ?? 'home'

  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'pages',
    context: { renderCourseBlock: true },
    depth: pageDepth,
    // Slugs are globally unique and indexed. Ancestor breadcrumbs must never
    // fill a candidate page before the requested document is considered.
    limit: 1,
    overrideAccess: false,
    where: {
      and: [
        { slug: { equals: lastSegment } },
        {
          or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
        },
      ],
    },
  })

  // Only the page's own resolved path is allowed to answer the request.
  const match = (result.docs as Page[])
    .map(withResolvedPageSlug)
    .find((page) => getPagePath(page) === normalizedPath)

  return match ?? null
})

export const getFeedItems = cache(async (source: FeedSource, limit: number) => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: source,
    overrideAccess: source !== 'events',
    limit,
    sort:
      source === 'operations'
        ? '-startedAt'
        : source === 'posts'
          ? // Posts can be published without an explicit date; creation time keeps
            // the order stable for those.
            ['-publishedAt', '-createdAt']
          : '-updatedAt',
    where:
      source === 'operations'
        ? {
            or: [{ isPublic: { equals: true } }, { isPublic: { exists: false } }],
          }
        : source === 'events'
          ? {
              visibility: { equals: 'public' },
            }
          : source === 'posts'
            ? {
                or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
              }
            : undefined,
  })

  return source === 'events'
    ? withEventActions(payload, result.docs as PayloadEvent[])
    : result.docs
})

export const getPublicOperations = cache(async () => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'operations',
    limit: 100,
    overrideAccess: false,
    sort: '-startedAt',
    where: {
      or: [{ isPublic: { equals: true } }, { isPublic: { exists: false } }],
    },
  })

  return result.docs as Operation[]
})

export const getPublicOperationById = cache(async (id: string) => {
  const resolvedId = parseOperationIdParam(id)
  const numericId = Number.parseInt(String(resolvedId ?? ''), 10)

  if (!Number.isFinite(numericId)) {
    return null
  }

  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'operations',
    limit: 1,
    overrideAccess: false,
    where: {
      and: [
        { id: { equals: numericId } },
        { or: [{ isPublic: { equals: true } }, { isPublic: { exists: false } }] },
      ],
    },
  })

  return (result.docs[0] as Operation | undefined) ?? null
})

export const getPublicPosts = cache(async () => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'posts',
    limit: 100,
    overrideAccess: false,
    sort: ['-publishedAt', '-createdAt'],
    where: {
      or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
    },
  })

  return (result.docs as Post[]).map((item) => withResolvedPostSlug(item))
})

export const getPublicEvents = cache(async (): Promise<PublicEvent[]> => {
  const payload = await getPayloadClient()
  const now = new Date().toISOString()
  const availability: Where = {
    or: [
      { endsAt: { greater_than_equal: now } },
      { and: [{ endsAt: { exists: false } }, { startsAt: { greater_than_equal: now } }] },
    ],
  }
  const [upcoming, archived] = await Promise.all([
    payload.find({
      collection: 'events',
      limit: 100,
      overrideAccess: false,
      sort: 'startsAt',
      where: { and: [{ visibility: { equals: 'public' } }, availability] },
    }),
    payload.find({
      collection: 'events',
      limit: 100,
      overrideAccess: false,
      sort: '-startsAt',
      where: {
        and: [
          { visibility: { equals: 'public' } },
          {
            or: [
              { endsAt: { less_than: now } },
              { and: [{ endsAt: { exists: false } }, { startsAt: { less_than: now } }] },
            ],
          },
        ],
      },
    }),
  ])

  return withEventActions(
    payload,
    [...upcoming.docs, ...archived.docs].map((item) => withResolvedEventSlug(item as PayloadEvent)),
  )
})

export const getPublicArchivedEvents = cache(async (page = 1) => {
  const payload = await getPayloadClient()
  const now = new Date().toISOString()
  const requestedPage = Math.max(1, page)
  const result = await payload.find({
    collection: 'events',
    limit: 25,
    overrideAccess: false,
    page: requestedPage,
    sort: '-startsAt',
    where: {
      and: [
        { visibility: { equals: 'public' } },
        {
          or: [
            { endsAt: { less_than: now } },
            { and: [{ endsAt: { exists: false } }, { startsAt: { less_than: now } }] },
          ],
        },
      ],
    },
  })

  return {
    docs: await withEventActions(
      payload,
      result.docs.map((item) => withResolvedEventSlug(item as PayloadEvent)),
    ),
    page: result.page ?? requestedPage,
    totalPages: result.totalPages,
  }
})

export const getPublicPostBySlug = cache(async (slug: string) => {
  const normalizedSlug = toPublicSlug(slug)
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'posts',
    limit: 1,
    overrideAccess: false,
    where: {
      and: [
        { slug: { equals: normalizedSlug } },
        {
          or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
        },
      ],
    },
  })

  if (result.docs[0]) {
    return withResolvedPostSlug(result.docs[0] as Post)
  }

  const legacyResult = await payload.find({
    collection: 'posts',
    depth: 0,
    pagination: false,
    overrideAccess: false,
    select: { slug: true, title: true },
    where: {
      or: [{ _status: { equals: 'published' } }, { _status: { exists: false } }],
    },
  })

  return (
    (legacyResult.docs as Post[])
      .map((item) => withResolvedPostSlug(item))
      .find((item) => sameNormalizedSlug(item.slug, normalizedSlug)) ?? null
  )
})

export const getPublicEventBySlug = cache(async (slug: string): Promise<PayloadEvent | null> => {
  const normalizedSlug = toPublicSlug(slug)
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'events',
    limit: 1,
    overrideAccess: false,
    where: {
      and: [{ slug: { equals: normalizedSlug } }, { visibility: { equals: 'public' } }],
    },
  })

  if (result.docs[0]) {
    return withResolvedEventSlug(result.docs[0] as PayloadEvent)
  }

  const legacyResult = await payload.find({
    collection: 'events',
    depth: 0,
    pagination: false,
    overrideAccess: false,
    select: { slug: true, title: true },
    where: {
      visibility: { equals: 'public' },
    },
  })

  return (
    (legacyResult.docs as PayloadEvent[])
      .map((item) => withResolvedEventSlug(item))
      .find((item) => sameNormalizedSlug(item.slug, normalizedSlug)) ?? null
  )
})

export const getPublicEquipment = cache(async () => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'equipment',
    limit: 100,
    overrideAccess: false,
    sort: 'name',
  })

  return (result.docs as Equipment[]).map((item) => withResolvedEquipmentSlug(item))
})

export const getPublicEquipmentBySlug = cache(async (slug: string) => {
  const normalizedSlug = toPublicSlug(slug)
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'equipment',
    limit: 1,
    overrideAccess: false,
    where: {
      slug: { equals: normalizedSlug },
    },
  })

  if (result.docs[0]) {
    return withResolvedEquipmentSlug(result.docs[0] as Equipment)
  }

  const legacyResult = await payload.find({
    collection: 'equipment',
    depth: 0,
    pagination: false,
    overrideAccess: false,
    select: { name: true, slug: true },
    sort: 'name',
  })

  return (
    (legacyResult.docs as Equipment[])
      .map((item) => withResolvedEquipmentSlug(item))
      .find((item) => sameNormalizedSlug(item.slug, normalizedSlug)) ?? null
  )
})

export const getPublicEquipmentById = cache(async (id: number | string) => {
  const numericId = parseStrictNumericId(id)

  if (numericId === null) {
    return null
  }

  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'equipment',
    limit: 1,
    overrideAccess: false,
    where: { id: { equals: numericId } },
  })

  return (result.docs[0] as Equipment | undefined) ?? null
})

export const getPublicCrew = cache(async () => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'crew',
    limit: 100,
    overrideAccess: false,
    sort: 'name',
  })

  return result.docs as Crew[]
})

export const getPublicCrewById = cache(async (id: string) => {
  const numericId = parseStrictNumericId(id)

  if (numericId === null) {
    return null
  }

  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'crew',
    limit: 1,
    overrideAccess: false,
    where: { id: { equals: numericId } },
  })

  return (result.docs[0] as Crew | undefined) ?? null
})

export const getPublicFaqs = cache(async () => {
  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'faqs',
    pagination: false,
    overrideAccess: false,
    sort: 'question',
  })

  return result.docs as Faq[]
})

export const getPublicFaqById = cache(async (id: string) => {
  const numericId = parseStrictNumericId(id)

  if (numericId === null) {
    return null
  }

  const payload = await getPayloadClient()
  const result = await payload.find({
    collection: 'faqs',
    limit: 1,
    overrideAccess: false,
    where: { id: { equals: numericId } },
  })

  return (result.docs[0] as Faq | undefined) ?? null
})
