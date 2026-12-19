import { CourseNavLink } from './CourseNavLink'
import { trustredRoles, userHasRole } from '@/access/hasRole'
import type { ReactNode } from 'react'
import { courseContext } from './context'

export default async function CourseLayout({ children }: { children: ReactNode }) {
  const { canManageCourses, canReviewCourses, user } = await courseContext()
  return (
    <>
      <nav
        aria-label="Kursnavigation"
        className="mb-6 flex flex-wrap gap-x-5 gap-y-3 font-semibold underline"
      >
        <CourseNavLink href="/manage/courses">Übersicht</CourseNavLink>
        <CourseNavLink href="/manage/courses#kurse">Kurse</CourseNavLink>
        <CourseNavLink href="/manage/courses/registrations">Anmeldungen</CourseNavLink>
        <CourseNavLink href="/manage/courses/waitlist">Warteliste</CourseNavLink>
        {canReviewCourses && (
          <>
            <CourseNavLink href="/manage/courses/payments">Zahlungen</CourseNavLink>
            <CourseNavLink href="/manage/courses/communication">Kommunikation</CourseNavLink>
          </>
        )}
        {canManageCourses && (
          <CourseNavLink href="/manage/courses#einstellungen">Kurszugänge</CourseNavLink>
        )}
        {userHasRole(user, trustredRoles.settings) && (
          <CourseNavLink href="/manage/settings/courses">Kurseinstellungen</CourseNavLink>
        )}
      </nav>
      {children}
    </>
  )
}
