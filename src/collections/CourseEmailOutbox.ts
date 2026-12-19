import { courseCollection } from './CourseCollection'

export const CourseEmailOutbox = courseCollection(
  'course-email-outbox',
  [
    {
      name: 'registration',
      type: 'relationship',
      relationTo: 'course-registrations',
      required: true,
    },
    // Keep a minimal terminal row after clearing the message to prevent replay.
    { name: 'eventKey', type: 'text', required: true, unique: true },
    { name: 'templateKey', type: 'text', required: true },
    { name: 'recipientEmail', type: 'email' },
    { name: 'subject', type: 'text' },
    { name: 'text', type: 'textarea' },
    { name: 'html', type: 'textarea' },
    {
      name: 'status',
      type: 'select',
      required: true,
      options: ['queued', 'sent', 'failed', 'suppressed'],
      defaultValue: 'queued',
    },
    { name: 'attempt', type: 'number', required: true, defaultValue: 0, min: 0 },
    { name: 'nextAttemptAt', type: 'date' },
    { name: 'leaseOwner', type: 'text' },
    { name: 'leaseExpiresAt', type: 'date' },
    { name: 'confirmationTokenHash', type: 'text' },
    { name: 'reminderStartsAt', type: 'date' },
    { name: 'reminderDaysBefore', type: 'number', min: 1, max: 60 },
    { name: 'failedAt', type: 'date' },
    { name: 'lastError', type: 'textarea' },
  ],
  [{ fields: ['status', 'nextAttemptAt'] }],
)
