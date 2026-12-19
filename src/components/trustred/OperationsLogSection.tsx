import Link from 'next/link'

import { OperationsArchive } from '@/components/trustred/OperationsArchive'
import { OperationsTable } from '@/components/trustred/OperationsTable'
import { getOperationMeta } from '@/lib/trustred/operations'
import { getSiteTimeZone } from '@/lib/trustred/time'
import type { Operation } from '@/payload-types'

type Props = {
  archive?: Awaited<ReturnType<typeof import('@/lib/trustred/archive').operationArchive>> | null
  eyebrow?: string | null
  headline: string
  intro?: string | null
  maxItems?: number | null
  operations: Operation[]
  showFilters?: boolean | null
  showStats?: boolean | null
}

export function OperationsLogSection({
  archive,
  eyebrow,
  headline,
  intro,
  maxItems,
  operations,
  showFilters = true,
  showStats = true,
}: Props) {
  const visibleOperations = operations.slice(0, Math.max(1, maxItems ?? 100))
  const categoryCounts = (archive?.summary ?? visibleOperations).reduce<Map<string, number>>(
    (counts, operation) => {
      const label = getOperationMeta(operation.category).label
      counts.set(label, (counts.get(label) ?? 0) + 1)
      return counts
    },
    new Map(),
  )

  return (
    <div className="grid gap-6">
      <div className="ff-section-head">
        {eyebrow ? <p className="ff-kicker">{eyebrow}</p> : null}
        <h2 className="text-[clamp(2rem,5vw,4rem)]">{headline}</h2>
        {intro ? <p className="text-lg leading-8 text-neutral-700">{intro}</p> : null}
      </div>

      {showStats ? (
        <div className="grid gap-4 md:grid-cols-4">
          <article className="ff-card">
            <p className="ff-label">Freigegebene Einsätze</p>
            <p className="mt-3 font-headline text-4xl font-semibold text-neutral-900">
              {archive?.summary.length ?? visibleOperations.length}
            </p>
          </article>
          {[...categoryCounts.entries()].slice(0, 3).map(([label, count]) => (
            <article className="ff-card" key={label}>
              <p className="ff-label">{label}</p>
              <p className="mt-3 font-headline text-4xl font-semibold text-neutral-900">{count}</p>
            </article>
          ))}
        </div>
      ) : null}

      {archive && showFilters && (
        <form method="get" className="ff-card flex flex-wrap gap-4 items-end">
          <label>
            Jahr
            <select name="jahr" className="ff-input" defaultValue={archive.year ?? ''}>
              <option value="">Alle</option>
              {archive.years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </select>
          </label>
          <label>
            Einsatzart
            <select name="art" className="ff-input" defaultValue={archive.category ?? ''}>
              <option value="">Alle</option>
              {archive.categories.map((c) => (
                <option key={c} value={c}>
                  {getOperationMeta(c).label}
                </option>
              ))}
            </select>
          </label>
          <button className="ff-btn-accent" type="submit">
            Filtern
          </button>
          <Link className="ff-btn-ghost" href="/einsaetze">
            Filter zurücksetzen
          </Link>
          <span>{archive.total} Treffer</span>
        </form>
      )}
      {showFilters && !archive ? (
        <OperationsArchive operations={visibleOperations} timeZone={getSiteTimeZone()} />
      ) : (
        <OperationsTable operations={visibleOperations} timeZone={getSiteTimeZone()} />
      )}

      {visibleOperations.length === 0 ? (
        <article className="ff-card grid gap-4 border-dashed">
          <div>
            <p className="ff-kicker">Noch keine Einsatzberichte</p>
            <h3 className="text-[clamp(1.4rem,4vw,2.2rem)]">
              Aktuell sind keine freigegebenen öffentlichen Einsätze hinterlegt.
            </h3>
          </div>
          <p className="text-sm leading-7 text-neutral-700">
            Öffentliche Einsatzberichte erscheinen hier erst nach bewusster Freigabe. Für akute
            Hilfe gilt immer der Notruf, für allgemeine Fragen der direkte Kontakt zur Wehr.
          </p>
          <div className="flex flex-wrap gap-3">
            <Link className="ff-btn-accent" href="/kontakt">
              Kontakt zur Wehr
            </Link>
            <Link className="ff-btn-ghost" href="/sicherheit">
              Sicherheitshinweise
            </Link>
          </div>
        </article>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Link className="ff-btn-accent" href="/">
          Zur Startseite
        </Link>
        <Link className="ff-btn-ghost" href="/kontakt">
          Kontakt zur Wehr
        </Link>
      </div>
    </div>
  )
}
