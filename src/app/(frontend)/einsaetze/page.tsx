import { operationArchive } from '@/lib/trustred/archive'
import { ArchivePager } from '@/components/trustred/ArchivePager'
import { ConfiguredPageRoute } from '@/components/trustred/ConfiguredPageRoute'
import { OperationsLogSection } from '@/components/trustred/OperationsLogSection'
import { SiteShell } from '@/components/trustred/SiteShell'
import { getSiteSettings } from '@/lib/trustred/cms'

type Props = {
  searchParams: Promise<{
    submittedForm?: string | string[]
  }>
}

export default async function OperationsIndexPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams
  const configuredPage = await ConfiguredPageRoute({
    archiveQuery: resolvedSearchParams,
    pageSlug: 'einsaetze',
    pathname: '/einsaetze',
    submittedForm:
      typeof resolvedSearchParams.submittedForm === 'string'
        ? resolvedSearchParams.submittedForm
        : null,
  })

  if (configuredPage) {
    return configuredPage
  }

  const [archive, settings] = await Promise.all([
    operationArchive(resolvedSearchParams),
    getSiteSettings(),
  ])

  return (
    <SiteShell pathname="/einsaetze" settings={settings}>
      <section className="ff-section">
        <div className="site-container">
          <OperationsLogSection
            eyebrow="Einsatzhistorie"
            headline="Öffentliche Einsatzübersicht"
            intro="Kompakte Übersicht der zuletzt freigegebenen Einsätze. Die Darstellung orientiert sich bewusst am dichten, schnell scanbaren Trustred-Muster aus dem bisherigen System."
            archive={archive}
            operations={archive.docs}
            showFilters
            showStats
          />
          <ArchivePager archive={archive} />
        </div>
      </section>
    </SiteShell>
  )
}
