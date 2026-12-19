import Link from 'next/link'
import { notFound } from 'next/navigation'
import { CourseCards } from '@/components/trustred/CourseCards'
import { getPayloadClient } from '@/lib/trustred/cms'
import { listPublicCourses } from '@/lib/trustred/courses/public'

export default async function Catalogue({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>
}) {
  const result = await listPublicCourses(await getPayloadClient(), {
    page: Number((await searchParams).page),
  })
  if (!result) notFound()
  const { docs, page, totalPages } = result
  if (page > 1 && !docs.length) notFound()
  return (
    <>
      <h1 className="text-4xl">Kurse</h1>
      <h2 className="text-2xl">Kommende Termine</h2>
      {docs.length ? <CourseCards courses={docs} /> : <p>Derzeit sind keine Kurse geplant.</p>}
      {totalPages > 1 && (
        <nav aria-label="Kursseiten" className="flex flex-wrap gap-4">
          {page > 1 && <Link href={'/kurse?page=' + (page - 1)}>Zurück</Link>}
          Seite {page} von {totalPages}
          {page < totalPages && <Link href={'/kurse?page=' + (page + 1)}>Weiter</Link>}
        </nav>
      )}
      <Link className="underline" href="/kurse/bestaetigung-erneut-senden">
        Bestätigungslink erneut anfordern
      </Link>
    </>
  )
}
