import { APIError } from 'payload'
import { courseCollection } from './CourseCollection'

function preventMutation(): never {
  throw new APIError('Course activity is append-only.', 403)
}

export const CourseActivity = courseCollection(
  'course-activity',
  [
    { name: 'entityType', type: 'text', required: true },
    { name: 'entityId', type: 'text', required: true },
    { name: 'actor', type: 'relationship', relationTo: 'users' },
    { name: 'legacyActorId', type: 'text' },
    { name: 'action', type: 'text', required: true },
    { name: 'oldValue', type: 'json' },
    { name: 'newValue', type: 'json' },
    { name: 'occurredAt', type: 'date', required: true },
  ],
  [{ fields: ['entityType', 'entityId', 'occurredAt'] }],
  'actor',
)

CourseActivity.hooks = {
  ...CourseActivity.hooks,
  beforeChange: [
    ({ operation }) => {
      if (operation === 'update') preventMutation()
    },
  ],
  beforeDelete: [preventMutation],
}
