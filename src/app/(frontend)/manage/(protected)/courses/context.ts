import { headers } from 'next/headers'
import { assertCourseOrigin } from '@/lib/trustred/courses/settings'
import { notFound, redirect } from 'next/navigation'
import { createLocalReq } from 'payload'

import { getCoursePermissions } from '@/access/courses'
import { getCourse } from '@/lib/trustred/courses/queries'
import { requireManagementContext } from '@/lib/trustred/editorial'

export const statusLabels = { draft: 'Entwurf', active: 'Aktiv', archived: 'Archiviert' }

export async function courseContext(write = false) {
  const { payload, user, access } = await requireManagementContext()
  if (!access.courses) redirect('/manage')
  const permissions = getCoursePermissions(user)
  if (write && !permissions.canManageCourses) redirect('/manage/courses')
  return { req: await createLocalReq({ user }, payload), user, ...permissions }
}

export async function courseMutationContext(review = false) {
  assertCourseOrigin(await headers())
  const context = await courseContext(!review)
  if (review && !context.canReviewCourses) redirect('/manage/courses')
  return context
}

export async function loadCourse(id: string, write = false) {
  const context = await courseContext(write)
  if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id))) notFound()
  const course = await getCourse(context.req, Number(id))
  if (!course) notFound()
  return { ...context, course }
}

export function formatFee(cents: number) {
  return Math.floor(cents / 100) + ',' + String(cents % 100).padStart(2, '0')
}

export function formatRevenue(groups?: { currency: string; totalRevenueCents: number }[]) {
  return groups?.length
    ? groups
        .map(({ currency, totalRevenueCents }) =>
          currency === 'UNKNOWN'
            ? totalRevenueCents + ' Cent (Währung unbekannt)'
            : formatFee(totalRevenueCents) + ' ' + currency,
        )
        .join(' · ')
    : 'Keine Zahlungen'
}
