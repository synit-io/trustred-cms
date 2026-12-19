import { equipmentArchive } from '@/lib/trustred/archive'
import { ArchivePager } from '@/components/trustred/ArchivePager'
import { ConfiguredPageRoute } from '@/components/trustred/ConfiguredPageRoute'
import { EquipmentOverviewSection } from '@/components/trustred/EquipmentOverviewSection'
import { SiteShell } from '@/components/trustred/SiteShell'
import { getSiteSettings } from '@/lib/trustred/cms'

type Props = {
  searchParams: Promise<{
    submittedForm?: string | string[]
  }>
}

export default async function EquipmentIndexPage({ searchParams }: Props) {
  const resolvedSearchParams = await searchParams
  const configuredPage = await ConfiguredPageRoute({
    archiveQuery: resolvedSearchParams,
    pageSlug: 'technik',
    pathname: '/technik',
    submittedForm:
      typeof resolvedSearchParams.submittedForm === 'string'
        ? resolvedSearchParams.submittedForm
        : null,
  })

  if (configuredPage) {
    return configuredPage
  }

  const [archive, settings] = await Promise.all([
    equipmentArchive(resolvedSearchParams),
    getSiteSettings(),
  ])

  return (
    <SiteShell pathname="/technik" settings={settings}>
      <section className="ff-section">
        <div className="site-container">
          <EquipmentOverviewSection
            equipment={archive.docs}
            eyebrow="Technik"
            headline="Fahrzeuge und Ausstattung"
            intro="Übersicht über Fahrzeuge, Funkrufnamen und zentrale technische Merkmale."
            maxItems={12}
            showFeaturedProfile
            showStats
          />
          <ArchivePager archive={archive} />
        </div>
      </section>
    </SiteShell>
  )
}
