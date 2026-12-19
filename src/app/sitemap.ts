import type { MetadataRoute } from 'next'
import { getPagePath, getPayloadClient } from '@/lib/trustred/cms'
import { getPublicOrigin } from '@/lib/trustred/environment'
import { discoverableCourses, indexableCourseSlug } from '@/lib/trustred/courses/discovery'
import { getPostPath, getEquipmentPath, getEventPath } from '@/lib/trustred/public-content'
import { getOperationDetailPath } from '@/lib/trustred/operations'
import { resolvePublicSlug } from '@/lib/trustred/slugify'

export const dynamic = 'force-dynamic'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const payload = await getPayloadClient()
  const options = { pagination: false, overrideAccess: false, depth: 0 } as const
  const [pages, posts, equipment, events, operations] = await Promise.all([
    payload.find({
      ...options,
      collection: 'pages',
      select: { slug: true, title: true, breadcrumbs: true },
    }),
    payload.find({ ...options, collection: 'posts', select: { slug: true, title: true } }),
    payload.find({ ...options, collection: 'equipment', select: { slug: true, name: true } }),
    payload.find({ ...options, collection: 'events', select: { slug: true, title: true } }),
    payload.find({
      ...options,
      collection: 'operations',
      select: { startedAt: true, location: true },
    }),
  ])
  const paths = new Set([
    ...pages.docs
      .map(getPagePath)
      .filter((path) => !/^\/(kurse|manage|setup|admin|api)(\/|$)/.test(path)),
    ...posts.docs.map((item) => getPostPath(resolvePublicSlug(item.slug, item.title))),
    ...equipment.docs.map((item) => getEquipmentPath(resolvePublicSlug(item.slug, item.name))),
    ...events.docs.map((item) => getEventPath(resolvePublicSlug(item.slug, item.title))),
    ...operations.docs.map(getOperationDetailPath),
  ])
  if (await discoverableCourses()) {
    paths.add('/kurse')
    // Course records are private. Match the public catalogue filter and project only the slug.
    const courses = await payload.find({
      ...options,
      collection: 'courses',
      overrideAccess: true,
      where: { status: { equals: 'active' }, startsAt: { greater_than: new Date().toISOString() } },
      select: { slug: true },
    })
    for (const item of courses.docs)
      if (indexableCourseSlug(item.slug)) paths.add('/kurse/' + item.slug)
  }
  return Array.from(paths, (path) => ({ url: getPublicOrigin() + path }))
}
