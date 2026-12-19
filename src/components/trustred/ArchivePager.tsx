import Link from 'next/link'

export function ArchivePager({
  archive,
}: {
  archive: { page: number; totalPages: number; year?: string; category?: string }
}) {
  const { page, totalPages, year, category } = archive
  if (totalPages <= 1 && page === 1) return null
  function href(value: number) {
    const params = new URLSearchParams({ seite: String(value) })
    if (year) params.set('jahr', year)
    if (category) params.set('art', category)
    return '?' + params.toString()
  }
  return (
    <nav className="flex flex-wrap gap-3 items-center my-4" aria-label="Archivseiten">
      {page > 1 && (
        <Link className="ff-btn-ghost" href={href(Math.max(1, Math.min(page - 1, totalPages)))}>
          Zurück
        </Link>
      )}
      {page > totalPages ? 'Seite nicht gefunden' : `Seite ${page} von ${totalPages}`}
      {page < totalPages && (
        <Link className="ff-btn-ghost" href={href(page + 1)}>
          Weiter
        </Link>
      )}
    </nav>
  )
}
