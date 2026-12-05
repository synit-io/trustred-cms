import { createPublicMetadata } from '@/lib/trustred/metadata'
import { notFound, redirect } from 'next/navigation'

import { PageRenderer } from '@/components/trustred/PageRenderer'
import { SiteShell } from '@/components/trustred/SiteShell'
import { getPageBySlug, getPayloadClient, getSiteSettings } from '@/lib/trustred/cms'
import { normalizePublicPath } from '@/lib/trustred/slugify'
import { countUsers } from '@/lib/trustred/setup'
import { getCurrentTimestamp } from '@/lib/trustred/time'

type Props = {
  params: Promise<{
    slug?: string[]
  }>
  searchParams: Promise<{
    submittedForm?: string | string[]
  }>
}

/**
 * Request paths arrive percent-encoded and in any casing. Normalising them keeps
 * lookups and the rendered canonical path identical to the stored page slug.
 */
function normalizeRequestPath(slug?: string[]) {
  const decoded = (slug ?? []).map((segment) => {
    try {
      return decodeURIComponent(segment)
    } catch {
      return segment
    }
  })

  return normalizePublicPath(decoded.join('/'))
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params
  const path = normalizeRequestPath(slug)
  const [doc, settings] = await Promise.all([
    getPageBySlug(path === '/' ? 'home' : path.slice(1)),
    getSiteSettings(),
  ])
  return createPublicMetadata(doc, settings.siteName)
}

export default async function TrustredPage({ params, searchParams }: Props) {
  const { slug } = await params
  const resolvedSearchParams = await searchParams
  const requestPath = normalizeRequestPath(slug)
  const resolvedPath = requestPath === '/' ? 'home' : requestPath.slice(1)
  const submittedForm =
    typeof resolvedSearchParams.submittedForm === 'string'
      ? resolvedSearchParams.submittedForm
      : null
  const userCount = await countUsers(await getPayloadClient())

  if (userCount === 0) {
    redirect('/setup?step=admin')
  }

  const [page, settings] = await Promise.all([getPageBySlug(resolvedPath), getSiteSettings()])

  if (!page) {
    notFound()
  }

  const pathname = requestPath

  return (
    <SiteShell pathname={pathname} settings={settings}>
      <PageRenderer
        currentTimestamp={getCurrentTimestamp()}
        page={page}
        pathname={pathname}
        submittedForm={submittedForm}
      />
    </SiteShell>
  )
}
