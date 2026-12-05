import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'

import {
  editorialCollections,
  getEditorialPermissions,
  isEditorialCollectionSlug,
  loadCollectionDocs,
  requireEditorialContext,
} from '@/lib/trustred/editorial'
import { normalizePublicPath, resolvePublicSlug } from '@/lib/trustred/slugify'
import {
  getEquipmentPath,
  getEventPath,
  getFaqPath,
  getPostPath,
} from '@/lib/trustred/public-content'
import { formatManageDateTime } from '@/lib/trustred/manage-format'
import type { Where } from 'payload'

type Props = {
  params: Promise<{
    collection: string
  }>
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}

const PAGE_SIZE = 25

type StateFilter = { label: string; value: string }

/** Filters only offered for collections that actually carry the field. */
const stateFilters: Record<string, StateFilter[]> = {
  events: [{ label: 'Intern', value: 'internal' }],
  operations: [{ label: 'Öffentlich', value: 'public' }],
  pages: [
    { label: 'Veröffentlicht', value: 'published' },
    { label: 'Entwurf', value: 'draft' },
  ],
  posts: [
    { label: 'Veröffentlicht', value: 'published' },
    { label: 'Entwurf', value: 'draft' },
  ],
}

function readSearchValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

function readPageNumber(value: string | string[] | undefined) {
  const page = Number.parseInt(String(readSearchValue(value) ?? ''), 10)

  return Number.isFinite(page) && page > 0 ? page : 1
}

function buildPageHref(collection: string, page: number, query: string, stateFilter: string) {
  const params = new URLSearchParams()

  if (query) params.set('q', query)
  if (stateFilter) params.set('state', stateFilter)
  if (page > 1) params.set('page', String(page))

  const search = params.toString()

  return `/manage/content/${collection}${search ? `?${search}` : ''}`
}

function getDocLabel(doc: Record<string, unknown>, titleField: string) {
  return String(doc[titleField] ?? doc.slug ?? doc.id ?? '')
}

function getDocPublicHref(collection: string, doc: Record<string, unknown>) {
  if (collection === 'posts' && doc.slug) {
    return getPostPath(resolvePublicSlug(String(doc.slug), String(doc.title ?? '')))
  }

  if (collection === 'events' && doc.slug && doc.visibility === 'public') {
    return getEventPath(resolvePublicSlug(String(doc.slug), String(doc.title ?? '')))
  }

  if (collection === 'operations' && doc.id && doc.isPublic !== false) {
    return `/einsaetze/${encodeURIComponent(String(doc.id))}`
  }

  if (collection === 'equipment' && doc.slug) {
    return getEquipmentPath(resolvePublicSlug(String(doc.slug), String(doc.name ?? '')))
  }

  if (collection === 'crew' && doc.id) {
    return `/team/${encodeURIComponent(String(doc.id))}`
  }

  if (collection === 'faqs' && doc.id) {
    return getFaqPath(String(doc.id))
  }

  if (collection === 'pages' && doc.slug) {
    const slug = resolvePublicSlug(String(doc.slug), String(doc.title ?? ''))
    return slug === 'home' ? '/' : normalizePublicPath(`/${slug}`)
  }

  return null
}

export default async function ManageCollectionPage({ params, searchParams }: Props) {
  const { collection } = await params

  if (!isEditorialCollectionSlug(collection)) {
    notFound()
  }

  const collectionSlug = collection
  const { payload, user } = await requireEditorialContext()
  const permissions = getEditorialPermissions(user)
  const operationsCollections = new Set(['events', 'operations'])

  if (
    (operationsCollections.has(collectionSlug) && !permissions.canAccessOperations) ||
    (!operationsCollections.has(collectionSlug) && !permissions.canAccessContent)
  ) {
    redirect('/manage')
  }

  const config = editorialCollections[collectionSlug]
  const resolvedSearchParams = (await searchParams) ?? {}
  const query = readSearchValue(resolvedSearchParams.q)?.trim() ?? ''
  const availableFilters = stateFilters[collectionSlug] ?? []
  const requestedFilter = readSearchValue(resolvedSearchParams.state)?.trim() ?? ''
  const stateFilter = availableFilters.some((filter) => filter.value === requestedFilter)
    ? requestedFilter
    : ''
  const searchTerms: Where[] = []

  if (query) {
    const numericQuery = Number.parseInt(query, 10)

    searchTerms.push({ [config.titleField]: { like: query } }, { slug: { like: query } })

    if (Number.isFinite(numericQuery) && String(numericQuery) === query) {
      searchTerms.push({ id: { equals: numericQuery } })
    }
  }

  if (stateFilter === 'published' || stateFilter === 'draft') {
    searchTerms.push({ _status: { equals: stateFilter } })
  }

  if (stateFilter === 'internal') {
    searchTerms.push({ visibility: { equals: 'internal' } })
  }

  if (stateFilter === 'public') {
    searchTerms.push({ isPublic: { equals: true } })
  }

  const { docs, page, totalDocs, totalPages } = await loadCollectionDocs(
    payload,
    user,
    collectionSlug,
    {
      limit: PAGE_SIZE,
      page: readPageNumber(resolvedSearchParams.page),
      where: searchTerms.length > 0 ? { and: searchTerms } : undefined,
    },
  )

  return (
    <div className="grid gap-6">
      <section className="ff-card flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div>
          <p className="ff-kicker">Collection</p>
          <h2 className="text-3xl">{config.label}</h2>
        </div>
        <Link className="ff-btn-accent" href={`/manage/content/${collection}/new`}>
          Neuen Eintrag anlegen
        </Link>
      </section>
      <form
        className="ff-card grid gap-4 md:grid-cols-[minmax(0,1fr)_14rem_auto] md:items-end"
        method="get"
      >
        <label>
          Suche
          <input
            className="ff-input"
            defaultValue={query}
            name="q"
            placeholder="Titel, Slug, ID, Kategorie, Ort"
          />
        </label>
        {availableFilters.length > 0 ? (
          <label>
            Filter
            <select className="ff-input" defaultValue={stateFilter} name="state">
              <option value="">Alles</option>
              {availableFilters.map((filter) => (
                <option key={filter.value} value={filter.value}>
                  {filter.label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button className="ff-btn-ghost" type="submit">
          Anwenden
        </button>
      </form>
      <section className="ff-card">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[42rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-neutral-200">
                <th className="py-3 pr-4 text-xs font-bold uppercase tracking-[0.06em] text-neutral-700">
                  Titel
                </th>
                <th className="py-3 pr-4 text-xs font-bold uppercase tracking-[0.06em] text-neutral-700">
                  ID
                </th>
                <th className="py-3 pr-4 text-xs font-bold uppercase tracking-[0.06em] text-neutral-700">
                  Aktualisiert
                </th>
                <th className="py-3 pr-4 text-xs font-bold uppercase tracking-[0.06em] text-neutral-700">
                  Status
                </th>
                <th className="py-3 text-xs font-bold uppercase tracking-[0.06em] text-neutral-700">
                  Aktion
                </th>
              </tr>
            </thead>
            <tbody>
              {docs.map((doc) => {
                const publicHref = getDocPublicHref(collectionSlug, doc)
                const statusLabel = doc._status
                  ? String(doc._status)
                  : doc.visibility
                    ? String(doc.visibility)
                    : doc.isPublic === false
                      ? 'intern'
                      : 'aktiv'

                return (
                  <tr className="border-b border-neutral-100" key={String(doc.id)}>
                    <td className="py-3 pr-4">
                      <div className="grid gap-1">
                        <span>{getDocLabel(doc, config.titleField)}</span>
                        {publicHref ? (
                          <Link
                            className="text-xs text-neutral-500 underline"
                            href={publicHref}
                            target="_blank"
                          >
                            Öffentliche Ansicht
                          </Link>
                        ) : null}
                      </div>
                    </td>
                    <td className="py-3 pr-4 text-neutral-500">{String(doc.id)}</td>
                    <td className="py-3 pr-4 text-neutral-500">
                      {formatManageDateTime(doc.updatedAt)}
                    </td>
                    <td className="py-3 pr-4 text-neutral-500">{statusLabel}</td>
                    <td className="py-3">
                      <div className="flex flex-wrap gap-2">
                        <Link
                          className="ff-btn-ghost"
                          href={`/manage/content/${collectionSlug}/${doc.id}`}
                        >
                          Bearbeiten
                        </Link>
                        {publicHref ? (
                          <Link className="ff-btn-ghost" href={publicHref} target="_blank">
                            Ansehen
                          </Link>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })}
              {docs.length === 0 ? (
                <tr>
                  <td className="py-6 text-neutral-600" colSpan={5}>
                    Keine Einträge für die aktuelle Suche oder Filterung gefunden.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
        {totalPages > 1 ? (
          <nav
            aria-label="Seitennavigation"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-600"
          >
            <p>
              Seite {page} von {totalPages} · {totalDocs} Einträge
            </p>
            <div className="flex flex-wrap gap-2">
              {page > 1 ? (
                <Link
                  className="ff-btn-ghost"
                  href={buildPageHref(collectionSlug, page - 1, query, stateFilter)}
                >
                  Zurück
                </Link>
              ) : null}
              {page < totalPages ? (
                <Link
                  className="ff-btn-ghost"
                  href={buildPageHref(collectionSlug, page + 1, query, stateFilter)}
                >
                  Weiter
                </Link>
              ) : null}
            </div>
          </nav>
        ) : (
          <p className="mt-4 text-sm text-neutral-600">{totalDocs} Einträge</p>
        )}
      </section>
    </div>
  )
}
