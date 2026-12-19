import { courseMetadata } from '@/lib/trustred/courses/discovery'
import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { CourseFacts } from '@/components/trustred/CourseCards'
import { getPageBySlug, getPayloadClient, getSiteSettings } from '@/lib/trustred/cms'
import { getPublicCourse } from '@/lib/trustred/courses/public'
import { createPublicMetadata } from '@/lib/trustred/metadata'
import { CoursePageFallback } from '../CoursePageFallback'

type Props = {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ submittedForm?: string }>
}
const load = cache(async (slug: string) => getPublicCourse(await getPayloadClient(), slug))

export async function generateMetadata({ params }: Props) {
  const { slug } = await params
  const page = await getPageBySlug('kurse/' + slug)
  if (page) return createPublicMetadata(page, (await getSiteSettings()).siteName)
  const course = await load(slug)
  if (!course) return {}
  return {
    ...createPublicMetadata(
      { title: course.title, summary: course.description.slice(0, 180) },
      (await getSiteSettings()).siteName,
    ),
    ...(await courseMetadata(course.slug)),
  }
}

export default async function CourseDetail({ params, searchParams }: Props) {
  const { slug } = await params
  const path = 'kurse/' + slug
  if (await getPageBySlug(path))
    return <CoursePageFallback path={path} submittedForm={(await searchParams).submittedForm} />
  const course = await load(slug)
  if (!course) notFound()
  return (
    <>
      <Link className="underline" href="/kurse">
        Alle Kurse
      </Link>
      <article className="grid gap-6 [overflow-wrap:anywhere]">
        <h1 className="text-4xl">{course.title}</h1>
        {course.image?.src && (
          <Image
            {...course.image}
            src={course.image.src}
            alt={course.image.alt}
            className="max-h-96 w-full rounded-lg object-cover"
          />
        )}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <p className="whitespace-pre-wrap text-lg leading-8">{course.description}</p>
          <section className="ff-card grid content-start gap-5">
            <h2 className="text-xl">Termin und Anmeldung</h2>
            <CourseFacts course={course} />
            {course.canRegister && (
              <Link className="ff-btn-accent" href={'/kurse/' + slug + '/anmeldung'}>
                {course.actionLabel}
              </Link>
            )}
            <Link
              className="underline"
              href={'/kurse/bestaetigung-erneut-senden?courseId=' + course.id}
            >
              Bestätigungslink erneut anfordern
            </Link>
          </section>
        </div>
      </article>
    </>
  )
}
