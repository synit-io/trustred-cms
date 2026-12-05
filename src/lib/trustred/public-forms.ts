import { createHmac } from 'node:crypto'
import { headers } from 'next/headers'
import { cache } from 'react'

import { createLocalReq, type Payload } from 'payload'

import { getPayloadClient } from '@/lib/trustred/cms'
import { hasKnownClientAddress, resolveClientAddress } from '@/lib/trustred/client-address'
import { withDeferredEmails } from '@/lib/trustred/deferred-email'
import { consumeRateLimit } from '@/lib/trustred/rate-limit'
import { createLexicalTextContent, readLexicalText } from '@/lib/trustred/lexical'
import type { Form } from '@/payload-types'
import { getPayloadSecret } from '@/lib/trustred/environment'

type PublicFormKey = 'contact' | 'join'

type PublicFormField = NonNullable<Form['fields']>[number]
type PublicInputField = Exclude<PublicFormField, { blockType: 'message' }>
export type PublicFormReference =
  { id: number; kind: 'custom' } | { key: PublicFormKey; kind: 'preset' }

type PublicFormConfig = {
  description: string
  successMessage: string
  title: string
  fields: NonNullable<Form['fields']>
  submitButtonLabel: string
}

const MAX_FIELD_LENGTH = 5000
const MAX_SUBMISSION_LENGTH = 20_000
const RATE_LIMIT_MAX_SUBMISSIONS = 5
const RATE_LIMIT_MAX_SUBMISSIONS_PER_FORM = 30
const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000

const GENERIC_FORM_ERROR =
  'Das Formular konnte nicht übermittelt werden. Bitte versuche es später erneut.'

/** Submission problem whose message is written for visitors and safe to show them. */
export class PublicFormInputError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PublicFormInputError'
  }
}

export type PublicFormState = { error?: string }

/**
 * Maps a failed submission to form state. Anything that is not an explicit
 * visitor-facing message stays hidden behind a generic text, so database or
 * configuration failures do not leak into the page.
 */
export function toPublicFormError(error: unknown): PublicFormState {
  if (error instanceof PublicFormInputError) {
    return { error: error.message }
  }

  return { error: GENERIC_FORM_ERROR }
}

const defaultPublicForms: Record<PublicFormKey, PublicFormConfig> = {
  contact: {
    description: 'Allgemeine Kontaktanfragen an die Wehr. Keine Notrufe über dieses Formular.',
    successMessage: 'Danke für deine Nachricht. Wir melden uns so zeitnah wie möglich zurück.',
    submitButtonLabel: 'Nachricht senden',
    title: 'Kontaktformular',
    fields: [
      {
        blockType: 'text',
        label: 'Name',
        name: 'name',
        required: true,
        width: 50,
      },
      {
        blockType: 'email',
        label: 'E-Mail',
        name: 'email',
        required: true,
        width: 50,
      },
      {
        blockType: 'text',
        label: 'Betreff',
        name: 'subject',
        required: true,
        width: 100,
      },
      {
        blockType: 'textarea',
        label: 'Nachricht',
        name: 'message',
        required: true,
        width: 100,
      },
      {
        blockType: 'checkbox',
        label: 'Ich habe verstanden, dass Notrufe ausschließlich über 112 erfolgen.',
        name: 'notEmergencyAcknowledged',
        required: true,
        width: 100,
      },
    ],
  },
  join: {
    description: 'Anfrage für Interessierte, die mitmachen oder die Wehr kennenlernen möchten.',
    successMessage:
      'Danke für dein Interesse. Wir melden uns mit den nächsten Schritten und einem passenden Kennenlerntermin.',
    submitButtonLabel: 'Interesse senden',
    title: 'Mitmachen Formular',
    fields: [
      {
        blockType: 'text',
        label: 'Name',
        name: 'name',
        required: true,
        width: 50,
      },
      {
        blockType: 'email',
        label: 'E-Mail',
        name: 'email',
        required: true,
        width: 50,
      },
      {
        blockType: 'select',
        label: 'Bereich',
        name: 'interest',
        options: [
          { label: 'Aktive Einsatzabteilung', value: 'active' },
          { label: 'Jugend / Nachwuchs', value: 'youth' },
          { label: 'Unterstützung / Organisation', value: 'support' },
        ],
        placeholder: 'Passenden Bereich wählen',
        required: true,
        width: 50,
      },
      {
        blockType: 'select',
        label: 'Vorerfahrung',
        name: 'experience',
        options: [
          { label: 'Noch keine', value: 'none' },
          { label: 'Etwas Erfahrung', value: 'some' },
          { label: 'Bereits Feuerwehr / Hilfsorganisation', value: 'advanced' },
        ],
        placeholder: 'Vorerfahrung einschätzen',
        required: true,
        width: 50,
      },
      {
        blockType: 'textarea',
        label: 'Was interessiert dich besonders?',
        name: 'motivation',
        required: true,
        width: 100,
      },
      {
        blockType: 'checkbox',
        label:
          'Ich wünsche mir eine unverbindliche Rückmeldung zu Kennenlern- oder Mitmachmöglichkeiten.',
        name: 'followUpRequested',
        required: false,
        width: 100,
      },
    ],
  },
}

async function ensurePublicForm(payload: Payload, key: PublicFormKey) {
  const config = defaultPublicForms[key]
  const existing = await payload.find({
    collection: 'forms',
    limit: 1,
    where: {
      presetKey: {
        equals: key,
      },
    },
  })

  if (existing.docs[0]) {
    return existing.docs[0] as Form
  }

  // Upgrade path: earlier versions matched the built-in forms by their editable
  // title. Adopt that document once instead of creating a duplicate.
  const legacy = await payload.find({
    collection: 'forms',
    limit: 1,
    where: {
      title: {
        equals: config.title,
      },
    },
  })

  if (legacy.docs[0]) {
    return (await payload.update({
      collection: 'forms',
      data: { presetKey: key },
      id: legacy.docs[0].id,
    })) as Form
  }

  return (await payload.create({
    collection: 'forms',
    data: {
      confirmationMessage: createLexicalTextContent(config.successMessage),
      confirmationType: 'message',
      fields: config.fields,
      presetKey: key,
      submitButtonLabel: config.submitButtonLabel,
      title: config.title,
    },
  })) as Form
}

export const getPublicForm = cache(async (key: PublicFormKey) => {
  const payload = await getPayloadClient()
  return ensurePublicForm(payload, key)
})

export const getPublicFormByID = cache(async (id: number) => {
  const payload = await getPayloadClient()

  try {
    return (await payload.findByID({
      collection: 'forms',
      id,
    })) as Form
  } catch {
    return null
  }
})

export function getPublicFormConfig(key: PublicFormKey) {
  return defaultPublicForms[key]
}

export async function ensureDefaultPublicForms(payload: Payload) {
  await ensurePublicForm(payload, 'contact')
  await ensurePublicForm(payload, 'join')
}

export async function submitPublicForm(key: PublicFormKey, formData: FormData) {
  return submitConfiguredForm({ key, kind: 'preset' }, formData)
}

export async function getRenderablePublicForm(reference: PublicFormReference) {
  if (reference.kind === 'preset') {
    const form = await getPublicForm(reference.key)
    const config = getPublicFormConfig(reference.key)

    return {
      description: config.description,
      form,
      successMessage: config.successMessage,
    }
  }

  const form = await getPublicFormByID(reference.id)
  if (!form) {
    return null
  }

  return {
    description: undefined,
    form,
    successMessage:
      readConfirmationMessage(form) ||
      'Danke für deine Nachricht. Wir haben die Übermittlung erhalten.',
  }
}

export async function submitConfiguredForm(reference: PublicFormReference, formData: FormData) {
  if (String(formData.get('_website') ?? '').trim()) {
    throw new Error('Form submission rejected.')
  }

  const payload = await getPayloadClient()
  const form =
    reference.kind === 'preset'
      ? await ensurePublicForm(payload, reference.key)
      : await payload.findByID({
          collection: 'forms',
          id: reference.id,
        })
  const entries = validatePublicFormSubmission(form.fields ?? [], formData)
  const { address, fingerprint: requestFingerprint } = await getRequestFingerprint()
  const req = await createLocalReq({}, payload)
  const transactionID = await payload.db.beginTransaction({ behavior: 'immediate' })
  if (transactionID === null) {
    throw new Error('Database transactions must be enabled for form submissions.')
  }
  req.transactionID = transactionID

  try {
    const recentSubmissions = await payload.find({
      collection: 'form-submissions',
      depth: 0,
      limit: RATE_LIMIT_MAX_SUBMISSIONS,
      overrideAccess: true,
      req,
      where: {
        and: [
          { form: { equals: form.id } },
          { requestFingerprint: { equals: requestFingerprint } },
          {
            createdAt: {
              greater_than: new Date(Date.now() - RATE_LIMIT_WINDOW_MS).toISOString(),
            },
          },
        ],
      },
    })

    if (
      hasKnownClientAddress(address) &&
      recentSubmissions.totalDocs >= RATE_LIMIT_MAX_SUBMISSIONS
    ) {
      throw new PublicFormInputError('Zu viele Formularanfragen. Bitte versuche es später erneut.')
    }

    const perFormLimit = consumeRateLimit(
      `public-form:${form.id}`,
      RATE_LIMIT_MAX_SUBMISSIONS_PER_FORM,
      RATE_LIMIT_WINDOW_MS,
    )
    if (!perFormLimit.allowed) {
      throw new PublicFormInputError(
        `Zu viele Formularanfragen. Bitte in ${Math.ceil(perFormLimit.retryAfterSeconds / 60)} Minuten erneut versuchen.`,
      )
    }

    // The plugin sends the notification e-mails in an afterChange hook, which runs
    // while this transaction is open. Defer them until the write has committed.
    const deferred = await withDeferredEmails(() =>
      payload.create({
        collection: 'form-submissions',
        data: {
          form: form.id,
          requestFingerprint,
          submissionData: entries,
        },
        overrideAccess: true,
        req,
      }),
    )

    await payload.db.commitTransaction(transactionID)

    try {
      await deferred.deliver()
    } catch (error) {
      // The submission is stored already; losing the notification must not fail it.
      payload.logger.error({ err: error }, 'Form notification e-mail could not be sent')
    }
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID)
    throw error
  }

  return form
}

function readConfirmationMessage(form: Form) {
  return readLexicalText(form.confirmationMessage)
}

export function validatePublicFormSubmission(
  fields: NonNullable<Form['fields']>,
  formData: FormData,
) {
  let totalLength = 0

  const entries = fields.flatMap((field) => {
    if (field.blockType === 'message') {
      return []
    }

    const value = normalizeFieldValue(field as PublicInputField, formData)
    const label = field.label || field.name

    if (field.required && !value) {
      throw new PublicFormInputError(`${label} ist ein Pflichtfeld.`)
    }

    if (!value) {
      return []
    }

    if (value.length > MAX_FIELD_LENGTH) {
      throw new PublicFormInputError(`${label} ist zu lang.`)
    }

    if (field.blockType === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      throw new PublicFormInputError(`${label} enthält keine gültige E-Mail-Adresse.`)
    }

    if (field.blockType === 'number' && !Number.isFinite(Number(value))) {
      throw new PublicFormInputError(`${label} enthält keine gültige Zahl.`)
    }

    if (
      field.blockType === 'select' &&
      !(field.options ?? []).some((option) => option.value === value)
    ) {
      throw new PublicFormInputError(`${label} enthält keine gültige Auswahl.`)
    }

    totalLength += value.length

    return [{ field: field.name, value }]
  })

  if (totalLength > MAX_SUBMISSION_LENGTH) {
    throw new PublicFormInputError('Formularinhalt ist zu lang.')
  }

  return entries
}

function normalizeFieldValue(field: PublicInputField, formData: FormData) {
  if (field.blockType === 'checkbox') {
    return formData.has(field.name) ? 'Ja' : ''
  }

  return String(formData.get(field.name) ?? '').trim()
}

async function getRequestFingerprint() {
  const requestHeaders = await headers()
  const address = resolveClientAddress(requestHeaders)
  const secret = getPayloadSecret()

  return {
    address,
    fingerprint: createHmac('sha256', secret).update(address).digest('hex'),
  }
}
