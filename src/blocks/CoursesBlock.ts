import type { Block, TextFieldSingleValidation } from 'payload'
import { requestHasRole, trustredRoles } from '@/access/hasRole'
import { parseCourseSelection } from '@/lib/trustred/course-selection'

const validateSelection: TextFieldSingleValidation = (value, { siblingData }) => {
  const manual = (siblingData as { selection?: string })?.selection === 'manual'
  if (!manual && !value) return true
  return (
    parseCourseSelection(value).length > 0 || 'Bitte bis zu zwölf verschiedene Kurse auswählen.'
  )
}

export const CoursesBlock: Block = {
  slug: 'courses',
  interfaceName: 'PageCoursesBlock',
  labels: { singular: 'Kursliste', plural: 'Kurslisten' },
  fields: [
    { name: 'headline', type: 'text', required: true, defaultValue: 'Nächste Kurse' },
    { name: 'intro', type: 'textarea' },
    {
      name: 'limit',
      type: 'number',
      required: true,
      defaultValue: 3,
      min: 1,
      max: 12,
      validate: (value: number | null | undefined) =>
        (Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 12) ||
        'Bitte eine ganze Zahl von 1 bis 12 angeben.',
    },
    {
      name: 'selection',
      type: 'select',
      required: true,
      defaultValue: 'upcoming',
      options: [
        { label: 'Nächste Kurse', value: 'upcoming' },
        { label: 'Manuelle Auswahl', value: 'manual' },
      ],
    },
    // Ordered references only. Payload must never populate private course documents
    // in the public Pages API, even when callers request nested relationships.
    {
      name: 'courseIds',
      type: 'text',
      maxLength: 203,
      access: {
        read: ({ req }) =>
          (req.payloadAPI === 'local' && req.context.renderCourseBlock === true) ||
          requestHasRole(req, trustredRoles.content),
      },
      admin: {
        description: 'Bis zu zwölf Kurs-IDs, durch Kommas getrennt.',
        condition: (_, sibling) => sibling.selection === 'manual',
      },
      validate: validateSelection,
    },
    { name: 'showAvailability', type: 'checkbox', defaultValue: true },
    { name: 'showCatalogueLink', type: 'checkbox', defaultValue: true },
  ],
}
