import { reservedCourseSlugs } from '@/lib/trustred/courses/validation'
import { slugField } from '@/fields/slug'

import { CourseActivity } from './CourseActivity'
import { courseCollection } from './CourseCollection'
import { CourseConfirmations } from './CourseConfirmations'
import { CourseEmailLogs } from './CourseEmailLogs'
import { CourseEmailOutbox } from './CourseEmailOutbox'
import { CourseNotifications } from './CourseNotifications'
import { CoursePayments } from './CoursePayments'
import { CourseRateLimits } from './CourseRateLimits'
import { CourseRegistrations } from './CourseRegistrations'
import { CourseReservations } from './CourseReservations'

export const Courses = courseCollection(
  'courses',
  [
    { name: 'title', type: 'text', required: true },
    {
      ...slugField(),
      validate: (value: string | null | undefined) =>
        (!!value && !reservedCourseSlugs.includes(value)) ||
        'Bitte einen gültigen, freien URL-Namen eingeben.',
    },
    { name: 'description', type: 'textarea', required: true },
    { name: 'location', type: 'text', required: true },
    { name: 'startsAt', type: 'date', required: true },
    { name: 'endsAt', type: 'date', required: true },
    { name: 'registrationOpensAt', type: 'date' },
    { name: 'registrationClosesAt', type: 'date' },
    { name: 'capacity', type: 'number', required: true, min: 1 },
    { name: 'waitingListEnabled', type: 'checkbox', defaultValue: false },
    {
      name: 'pricingType',
      type: 'select',
      options: ['free', 'paid'],
      required: true,
      defaultValue: 'free',
    },
    { name: 'feeAmountCents', type: 'number', min: 1 },
    { name: 'feeCurrency', type: 'text', minLength: 3, maxLength: 3 },
    { name: 'reminderDaysBefore', type: 'number', min: 1, max: 60 },
    {
      name: 'status',
      type: 'select',
      options: ['draft', 'active', 'archived'],
      required: true,
      defaultValue: 'draft',
    },
    { name: 'featuredImage', type: 'upload', relationTo: 'media' },
    { name: 'revision', type: 'number', required: true, defaultValue: 1, min: 1 },
  ],
  [{ fields: ['status', 'startsAt'] }],
)

export const courseCollections = [
  Courses,
  CourseReservations,
  CourseRegistrations,
  CoursePayments,
  CourseConfirmations,
  CourseActivity,
  CourseEmailLogs,
  CourseEmailOutbox,
  CourseNotifications,
  CourseRateLimits,
]
