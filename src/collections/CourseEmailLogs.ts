import { courseCollection } from './CourseCollection'

export const CourseEmailLogs = courseCollection(
  'course-email-logs',
  [
    {
      name: 'registration',
      type: 'relationship',
      relationTo: 'course-registrations',
      required: true,
    },
    { name: 'recipientEmail', type: 'email', required: true },
    { name: 'templateKey', type: 'text', required: true },
    { name: 'subject', type: 'text', required: true },
    {
      name: 'deliveryStatus',
      type: 'select',
      required: true,
      options: ['queued', 'sent', 'failed', 'suppressed'],
    },
    { name: 'attempt', type: 'number', required: true, min: 0 },
    { name: 'sentAt', type: 'date', required: true },
    { name: 'errorMessage', type: 'textarea' },
  ],
  [{ fields: ['registration', 'sentAt'] }],
)
