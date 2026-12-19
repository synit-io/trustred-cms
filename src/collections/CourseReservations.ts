import { courseCollection } from './CourseCollection'

// Claim before checkout or free submission. A settled payment and its
// registration retain the same claim, so there is no gap on finalization.
export const CourseReservations = courseCollection(
  'course-reservations',
  [
    { name: 'course', type: 'relationship', relationTo: 'courses', required: true },
    { name: 'fingerprint', type: 'text', required: true },
  ],
  [{ fields: ['course', 'fingerprint'], unique: true }],
)
