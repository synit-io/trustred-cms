import { courseMetadata } from '@/lib/trustred/courses/discovery'
import { getPageBySlug, getSiteSettings } from '@/lib/trustred/cms'
import { createPublicMetadata } from '@/lib/trustred/metadata'
import Catalogue from './Catalogue'
import { CoursePageFallback } from './CoursePageFallback'

export async function generateMetadata() {
  const page = await getPageBySlug('kurse')
  return {
    ...createPublicMetadata(page ?? { title: 'Kurse' }, (await getSiteSettings()).siteName),
    ...(await courseMetadata()),
  }
}

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; submittedForm?: string }>
}) {
  if (await getPageBySlug('kurse'))
    return <CoursePageFallback path="kurse" submittedForm={(await searchParams).submittedForm} />
  return <Catalogue searchParams={searchParams} />
}
