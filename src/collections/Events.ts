import type { CollectionConfig, NumberFieldSingleValidation } from 'payload'

import { demoSeedMarker } from '@/fields/demoSeedMarker'

import { hasRole, requestHasRole, trustredRoles } from '@/access/hasRole'
import { publicEventReadAccess } from '@/access/publicReadAccess'
import { getCourseMode } from '@/lib/trustred/courses/settings'
import { slugField } from '@/fields/slug'

const validateCourse: NumberFieldSingleValidation = async (value, { req, previousValue }) => {
  if (value == null || value === previousValue) return true
  const invalid = 'Bitte einen veröffentlichten Kurs auswählen.'
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) return invalid
  if ((await getCourseMode(req.payload, req)) === 'disabled') return invalid
  const course = await req.payload.findByID({
    collection: 'courses',
    id: value,
    depth: 0,
    req,
    overrideAccess: true,
    disableErrors: true,
    select: { status: true },
  })
  return course?.status === 'active' || invalid
}

export const Events: CollectionConfig = {
  slug: 'events',
  admin: {
    defaultColumns: ['title', 'eventType', 'startsAt', 'visibility'],
    useAsTitle: 'title',
  },
  access: {
    create: hasRole(trustredRoles.operations),
    delete: hasRole(trustredRoles.operations),
    read: publicEventReadAccess,
    update: hasRole(trustredRoles.operations),
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      required: true,
    },
    slugField(),
    {
      name: 'eventType',
      type: 'select',
      options: [
        { label: 'Ausbildung', value: 'ausbildung' },
        { label: 'Übung', value: 'uebung' },
        { label: 'Jugend', value: 'jugend' },
        { label: 'Organisation', value: 'organisation' },
        { label: 'Öffentlich', value: 'oeffentlich' },
      ],
      required: true,
    },
    {
      name: 'visibility',
      type: 'select',
      defaultValue: 'public',
      options: [
        { label: 'Öffentlich', value: 'public' },
        { label: 'Intern', value: 'internal' },
      ],
      required: true,
    },
    {
      name: 'startsAt',
      type: 'date',
      required: true,
    },
    {
      name: 'endsAt',
      type: 'date',
    },
    {
      name: 'location',
      type: 'text',
      required: true,
    },
    {
      name: 'summary',
      type: 'textarea',
      required: true,
    },
    {
      name: 'featuredImage',
      type: 'upload',
      relationTo: 'media',
    },
    {
      name: 'showImagePlaceholder',
      type: 'checkbox',
      defaultValue: false,
    },
    {
      name: 'registrationEnabled',
      type: 'checkbox',
      defaultValue: false,
    },
    {
      // A Payload relationship makes GraphQL resolve the private courses type
      // even with hidden: true. Store its validated foreign key without population.
      name: 'courseId',
      type: 'number',
      index: true,
      admin: { hidden: true },
      access: { read: ({ req }) => requestHasRole(req, trustredRoles.operations) },
      validate: validateCourse,
    },
    demoSeedMarker,
  ],
}
