import type { Payload } from 'payload'

import { trustredRoles, userHasRole } from '@/access/hasRole'
import { getCourseMode } from '@/lib/trustred/courses/settings'
import type { User } from '@/payload-types'

export const courseRoles = ['course-viewer', 'course-approver', 'course-admin'] as const
export type CourseRole = (typeof courseRoles)[number]

export function getCoursePermissions(user: Pick<User, 'roles'> | null | undefined) {
  const canManageCourses =
    userHasRole(user, trustredRoles.settings) || userHasRole(user, ['course-admin'])
  const canReviewCourses = canManageCourses || userHasRole(user, ['course-approver'])
  return {
    canManageCourses,
    canReviewCourses,
    canViewCourses: canReviewCourses || userHasRole(user, ['course-viewer']),
  }
}

export async function getManagementAccess(payload: Payload, user: User | null | undefined) {
  const editorial = userHasRole(user, trustredRoles.anyEditorial)
  const courses =
    getCoursePermissions(user).canViewCourses && (await getCourseMode(payload)) !== 'disabled'
  const landing = editorial ? '/manage' : courses ? '/manage/courses' : null
  return { editorial, courses, landing }
}
