import { notFound } from 'next/navigation'
import { PageRenderer } from '@/components/trustred/PageRenderer'
import { getPageBySlug } from '@/lib/trustred/cms'
import { getCurrentTimestamp } from '@/lib/trustred/time'

export async function CoursePageFallback({
  path,
  submittedForm,
}: {
  path: string
  submittedForm?: string
}) {
  const page = await getPageBySlug(path)
  if (!page) notFound()
  return (
    <PageRenderer
      currentTimestamp={getCurrentTimestamp()}
      page={page}
      pathname={'/' + path}
      submittedForm={typeof submittedForm === 'string' ? submittedForm : null}
    />
  )
}
