import { getCourseMode } from './settings'
import { getPayloadClient } from '../cms'
import { getPublicOrigin } from '../environment'
import { isCourseDemo } from './demo'
import { reservedCourseSlugs } from './validation'

export function indexableCourseSlug(slug: string) {
  return /^[a-z0-9-]+$/.test(slug) && !reservedCourseSlugs.includes(slug)
}

export async function discoverableCourses() {
  return (
    process.env.TRUSTRED_INDEX_COURSES === 'true' &&
    !isCourseDemo() &&
    (await getCourseMode(await getPayloadClient())) !== 'disabled'
  )
}

export async function courseMetadata(slug?: string) {
  if ((slug !== undefined && !indexableCourseSlug(slug)) || !(await discoverableCourses()))
    return {}
  return {
    robots: { index: true, follow: true },
    alternates: { canonical: getPublicOrigin() + '/kurse' + (slug ? '/' + slug : '') },
  }
}
