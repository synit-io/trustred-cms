import { courseCollection } from './CourseCollection'

// Rotate the single digest in place. Reissue and consumption are recorded in activity.
export const CourseConfirmations = courseCollection('course-confirmations', [
  {
    name: 'registration',
    type: 'relationship',
    relationTo: 'course-registrations',
    required: true,
    unique: true,
  },
  { name: 'emailNormalized', type: 'email', required: true },
  { name: 'tokenDigest', type: 'text', required: true, unique: true },
  { name: 'issuedAt', type: 'date', required: true },
  { name: 'expiresAt', type: 'date', required: true, index: true },
  { name: 'usedAt', type: 'date' },
  { name: 'invalidatedAt', type: 'date' },
])
