import type { Metadata } from 'next'

import { getPublicOrigin } from '@/lib/trustred/environment'
import type { Media } from '@/payload-types'

/** Social crawlers need absolute URLs, so locally stored media is resolved against the site origin. */
function toAbsoluteImageUrl(image: number | Media | null | undefined) {
  if (!image || typeof image !== 'object' || !image.url) {
    return undefined
  }

  try {
    return new URL(image.url, getPublicOrigin()).toString()
  } catch {
    return undefined
  }
}

/** Use Payload's editable SEO fields for public pages and content details. */
export function createPublicMetadata(
  doc: {
    title?: string
    name?: string
    summary?: string | null
    excerpt?: string | null
    meta?: {
      title?: string | null
      description?: string | null
      image?: number | Media | null
    } | null
  } | null,
  siteName: string,
): Metadata {
  const title = doc?.meta?.title || doc?.title || doc?.name || siteName
  const description = doc?.meta?.description || doc?.summary || doc?.excerpt || undefined
  const images = [toAbsoluteImageUrl(doc?.meta?.image)].filter((url): url is string => Boolean(url))
  const imageList = images.length > 0 ? images : undefined
  return {
    title: title === siteName ? siteName : `${title} | ${siteName}`,
    ...(description ? { description } : {}),
    openGraph: { title, description, images: imageList },
  }
}
