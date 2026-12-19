import { courseCollection } from './CourseCollection'

export const CourseNotifications = courseCollection(
  'course-notifications',
  [
    { name: 'course', type: 'relationship', relationTo: 'courses', required: true },
    { name: 'courseSnapshot', type: 'json', required: true },
    { name: 'changes', type: 'json' },
    {
      name: 'event',
      type: 'select',
      required: true,
      options: ['course_cancelled', 'course_critical_update'],
    },
    { name: 'actor', type: 'relationship', relationTo: 'users' },
    { name: 'legacyActorId', type: 'text' },
    { name: 'cutoffAt', type: 'date', required: true },
    { name: 'cursor', type: 'json' },
    { name: 'recipientCount', type: 'number', required: true, defaultValue: 0, min: 0 },
    { name: 'completedAt', type: 'date', index: true },
  ],
  [],
  'actor',
)
