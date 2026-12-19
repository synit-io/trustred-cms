'use server'

import { getEditorialPermissions, requireEditorialContext } from './editorial'

export async function searchRelationships(
  collection: 'media' | 'forms' | 'equipment',
  query: string,
  page: number,
  selected: string,
) {
  const { payload, user } = await requireEditorialContext()
  if (
    !Number.isSafeInteger(page) ||
    page < 1 ||
    typeof query !== 'string' ||
    query.length > 120 ||
    !['media', 'forms', 'equipment'].includes(collection)
  )
    throw new Error('Ungültige Suche.')
  const access = getEditorialPermissions(user)
  if (collection === 'media' ? !access.canAccessMedia : !access.canAccessContent)
    throw new Error('Kein Zugriff.')
  const fields =
    collection === 'media'
      ? ['filename', 'alt']
      : collection === 'forms'
        ? ['title']
        : ['name', 'callSign']
  const options = {
    collection,
    user,
    depth: 0,
    overrideAccess: false,
    select: Object.fromEntries(fields.map((field) => [field, true])),
  }
  const result = await payload.find({
    ...options,
    sort: [fields[0], 'id'],
    page,
    limit: 25,
    where: query ? { or: fields.map((field) => ({ [field]: { contains: query } })) } : undefined,
  })
  const docs = result.docs
  if (
    Number.isSafeInteger(Number(selected)) &&
    Number(selected) > 0 &&
    !docs.some((doc) => doc.id === Number(selected))
  ) {
    const current = await payload.find({
      ...options,
      limit: 1,
      where: { id: { equals: Number(selected) } },
    })
    docs.unshift(...current.docs)
  }
  return {
    total: result.totalDocs,
    pages: result.totalPages,
    items: docs.map((doc) => ({
      value: String(doc.id),
      label:
        fields
          .map((field) => Reflect.get(doc, field))
          .filter(Boolean)
          .join(' · ') || '#' + doc.id,
    })),
  }
}
