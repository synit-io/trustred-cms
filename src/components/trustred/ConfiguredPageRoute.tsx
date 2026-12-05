import { PageRenderer } from '@/components/trustred/PageRenderer'
import { SiteShell } from '@/components/trustred/SiteShell'
import { getPageBySlug, getSiteSettings } from '@/lib/trustred/cms'
import { getCurrentTimestamp } from '@/lib/trustred/time'

type Props = {
  archivePage?: number
  faqOpenId?: string | null
  pageSlug: string | string[]
  pathname: string
  submittedForm?: string | null
}

export async function ConfiguredPageRoute({
  archivePage,
  pageSlug,
  pathname,
  submittedForm,
  faqOpenId,
}: Props) {
  const slugs = Array.isArray(pageSlug) ? pageSlug : [pageSlug]
  const [candidates, settings] = await Promise.all([
    Promise.all(slugs.map((slug) => getPageBySlug(slug))),
    getSiteSettings(),
  ])
  const page = candidates.find(Boolean)

  if (!page) {
    return null
  }

  return (
    <SiteShell pathname={pathname} settings={settings}>
      <PageRenderer
        archivePage={archivePage}
        currentTimestamp={getCurrentTimestamp()}
        faqOpenId={faqOpenId}
        page={page}
        pathname={pathname}
        submittedForm={submittedForm}
      />
    </SiteShell>
  )
}
