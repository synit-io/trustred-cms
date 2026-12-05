import type { Field } from 'payload'

/**
 * Marks records that the demo seeder created. "Demo-Daten löschen" only ever
 * removes documents carrying this marker, so real content with the same title is
 * never touched. Editors cannot change the value.
 */
export const demoSeedMarker: Field = {
  name: 'demoSeedId',
  type: 'text',
  access: {
    create: () => false,
    update: () => false,
  },
  admin: {
    hidden: true,
    readOnly: true,
  },
  index: true,
}
