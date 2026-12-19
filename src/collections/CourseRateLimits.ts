import type { CollectionConfig } from 'payload'

const deny = () => false

// Private SQLite counters. Atomic updates happen in the intake handler.
export const CourseRateLimits: CollectionConfig = {
  slug: 'course-rate-limits',
  admin: { hidden: true },
  access: {
    admin: deny,
    read: deny,
    create: deny,
    update: deny,
    delete: deny,
    unlock: deny,
    readVersions: deny,
  },
  graphQL: false,
  endpoints: false,
  lockDocuments: false,
  timestamps: false,
  fields: [
    { name: 'bucket', type: 'text', required: true, unique: true },
    { name: 'attempts', type: 'number', required: true },
    { name: 'expiresAt', type: 'number', required: true, index: true },
  ],
}
