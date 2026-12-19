'use server'

import { getEditorialPermissions, requireEditorialContext } from './editorial'
import { getPublicFormConfig, renderableFormCopy } from './public-forms'

export async function previewFormCopy(source: 'join' | 'contact' | number) {
  const { payload, user } = await requireEditorialContext()
  if (
    !getEditorialPermissions(user).canAccessContent ||
    !(
      source === 'contact' ||
      source === 'join' ||
      (typeof source === 'number' && source > 0 && Number.isSafeInteger(source))
    )
  )
    return null
  const preset = typeof source === 'string' ? getPublicFormConfig(source) : undefined
  const { docs } = await payload.find({
    collection: 'forms',
    user,
    overrideAccess: false,
    limit: 1,
    depth: 0,
    where:
      typeof source === 'number' ? { id: { equals: source } } : { presetKey: { equals: source } },
    select: { title: true, confirmationMessage: true, confirmationType: true },
  })
  const form = docs[0]
  if (!form && !preset) return null
  return {
    title: form?.title ?? preset?.title,
    redirect: form?.confirmationType === 'redirect',
    ...renderableFormCopy(form, preset),
  }
}
