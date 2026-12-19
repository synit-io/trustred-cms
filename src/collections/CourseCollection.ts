import {
  APIError,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
  type Field,
} from 'payload'

const deny = () => false

// A deleted CMS user clears the relationship. Keep a non-personal identifier
// alongside it, updating the snapshot when a different reviewer takes over.
function preserveActor(relation: string, snapshot: string): CollectionBeforeValidateHook {
  return ({ data, originalDoc }) => {
    if (!data?.[relation]) return data
    if (data[snapshot] && data[snapshot] !== originalDoc?.[snapshot]) return data
    const id = (value: unknown) =>
      value && typeof value === 'object' && 'id' in value ? value.id : value
    const actor = id(data[relation])
    if (originalDoc?.[snapshot] && id(originalDoc[relation]) === actor) return data
    return { ...data, [snapshot]: `cms:${actor}` }
  }
}

// Only server commands and the explicit public projection may read course records.
export function courseCollection(
  slug: string,
  fields: Field[],
  indexes: CollectionConfig['indexes'] = [],
  actor?: 'reviewedBy' | 'actor',
): CollectionConfig {
  return {
    slug,
    admin: { hidden: true },
    access: {
      admin: deny,
      create: deny,
      read: deny,
      update: deny,
      delete: deny,
      readVersions: deny,
      unlock: deny,
    },
    endpoints: false,
    graphQL: false,
    lockDocuments: false,
    hooks: {
      beforeValidate: [
        ...(actor
          ? [preserveActor(actor, actor === 'actor' ? 'legacyActorId' : 'legacyReviewerId')]
          : []),
        ({ data, originalDoc }) => {
          const record = { ...originalDoc, ...data }
          if (Boolean(record.sourceId) !== Boolean(record.legacyId)) {
            throw new APIError('Source and legacy ID must be supplied together.', 400)
          }
          return data
        },
      ],
    },
    fields: [
      ...fields,
      // Native records have neither ID. Keep source time separate from Payload's import time.
      { name: 'sourceId', type: 'text' },
      { name: 'legacyId', type: 'text' },
      { name: 'sourceCreatedAt', type: 'date' },
    ],
    indexes: [{ fields: ['sourceId', 'legacyId'], unique: true }, ...indexes],
  }
}
