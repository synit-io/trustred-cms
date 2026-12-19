import { EditorialConflict } from './editorial-write'
import type { Payload, PayloadRequest } from 'payload'

import { trustredRoles, userHasRole } from '@/access/hasRole'
import { createLexicalTextContent, readLexicalText } from '@/lib/trustred/lexical'
import { isValidSenderAddress, parseEmailAddressList } from '@/lib/trustred/email-address'
import { normalizeFormFieldName } from '@/lib/trustred/form-field-names'
import { safeFormRedirectPath } from '@/lib/trustred/form-redirect'
import type { Form, User } from '@/payload-types'

type FormField = NonNullable<Form['fields']>[number]
type FormEmail = NonNullable<Form['emails']>[number]

export type EditableFormFieldType = FormField['blockType']

export type EditableFormField = {
  blockType: EditableFormFieldType
  defaultValue?: boolean | number | string | null
  label?: string
  message?: string
  name?: string
  options?: Array<{
    label: string
    value: string
  }>
  placeholder?: string
  required?: boolean
  width?: number
}

export type EditableFormEmail = {
  bcc?: string
  cc?: string
  emailFrom?: string
  emailTo?: string
  message?: string
  replyTo?: string
  subject: string
}

function parseJsonArray<T>(value: FormDataEntryValue | null, label: string): T[] {
  const normalized = String(value ?? '').trim()

  if (!normalized) {
    return []
  }

  let parsed: unknown

  try {
    parsed = JSON.parse(normalized)
  } catch {
    // Silently dropping the payload would save the form without its fields and
    // notification addresses, so report the problem instead.
    throw new Error(`${label} konnten nicht gelesen werden. Bitte lade die Seite neu.`)
  }

  if (!Array.isArray(parsed)) {
    throw new Error(`${label} konnten nicht gelesen werden. Bitte lade die Seite neu.`)
  }

  return parsed as T[]
}

function toOptionalString(value: FormDataEntryValue | null) {
  const normalized = String(value ?? '').trim()
  return normalized || undefined
}

function clampWidth(value: unknown) {
  return Number(value) <= 50 ? 50 : 100
}

function normalizeNumber(value: unknown) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }

  const parsed = Number(String(value ?? '').trim())
  return Number.isFinite(parsed) ? parsed : undefined
}

function sanitizeOptions(options: EditableFormField['options']) {
  return (options ?? [])
    .map((option) => ({
      label: String(option?.label ?? '').trim(),
      value: String(option?.value ?? '').trim(),
    }))
    .filter((option) => option.label && option.value)
}

function sanitizeField(field: EditableFormField, index: number): FormField | null {
  const blockType = field.blockType

  if (!blockType) {
    return null
  }

  if (blockType === 'message') {
    const message = String(field.message ?? '').trim()

    return {
      blockType,
      message: createLexicalTextContent(message || 'Hinweis'),
    }
  }

  const label = String(field.label ?? '').trim()
  const baseName = String(field.name ?? '').trim() || label || `field_${index + 1}`
  const name = normalizeFormFieldName(baseName) || `field_${index + 1}`
  const common = {
    label: label || undefined,
    name,
    required: Boolean(field.required),
    width: clampWidth(field.width),
  }

  switch (blockType) {
    case 'checkbox':
      return {
        ...common,
        blockType,
        defaultValue: Boolean(field.defaultValue),
      }
    case 'number':
      return {
        ...common,
        blockType,
        defaultValue: normalizeNumber(field.defaultValue),
      }
    case 'select': {
      const options = sanitizeOptions(field.options)

      return {
        ...common,
        blockType,
        defaultValue: String(field.defaultValue ?? '').trim() || undefined,
        options: options.length > 0 ? options : [{ label: 'Option 1', value: 'option-1' }],
        placeholder: String(field.placeholder ?? '').trim() || undefined,
      }
    }
    case 'text':
      return {
        ...common,
        blockType,
        defaultValue: String(field.defaultValue ?? '').trim() || undefined,
      }
    case 'textarea':
      return {
        ...common,
        blockType,
        defaultValue: String(field.defaultValue ?? '').trim() || undefined,
      }
    case 'country':
      return {
        ...common,
        blockType,
      }
    case 'email':
      return {
        ...common,
        blockType,
      }
    case 'state':
      return {
        ...common,
        blockType,
      }
    default:
      return null
  }
}

function sanitizeRecipients(value: string | null | undefined, label: string) {
  const raw = String(value ?? '').trim()

  if (!raw) {
    return undefined
  }

  const { addresses, invalid } = parseEmailAddressList(raw)

  if (invalid.length > 0) {
    throw new Error(`${label} enthält keine gültige E-Mail-Adresse: ${invalid.join(', ')}`)
  }

  return addresses.join(', ')
}

function sanitizeEmail(email: EditableFormEmail): FormEmail | null {
  const subject = String(email.subject ?? '').trim()
  const emailTo = String(email.emailTo ?? '').trim()

  if (!subject && !emailTo) {
    return null
  }

  const message = String(email.message ?? '').trim()
  const emailFrom = String(email.emailFrom ?? '').trim()

  if (emailFrom && !isValidSenderAddress(emailFrom)) {
    throw new Error(`Absenderadresse ist ungültig: ${emailFrom}`)
  }

  return {
    bcc: sanitizeRecipients(email.bcc, 'BCC'),
    cc: sanitizeRecipients(email.cc, 'CC'),
    emailFrom: emailFrom || undefined,
    emailTo: sanitizeRecipients(emailTo, 'Empfänger'),
    message: message ? createLexicalTextContent(message) : undefined,
    replyTo: sanitizeRecipients(email.replyTo, 'Antwortadresse'),
    subject: subject || 'Neue Formular-Einsendung',
  }
}

export function getEditableFormFields(fields: Form['fields']): EditableFormField[] {
  return (fields ?? []).map((field) => {
    switch (field.blockType) {
      case 'message':
        return {
          blockType: field.blockType,
          message: readLexicalText(field.message),
        }
      case 'select':
        return {
          blockType: field.blockType,
          defaultValue: field.defaultValue ?? '',
          label: field.label ?? '',
          name: field.name,
          options: (field.options ?? []).map((option) => ({
            label: option.label,
            value: option.value,
          })),
          placeholder: field.placeholder ?? '',
          required: Boolean(field.required),
          width: field.width ?? 100,
        }
      case 'checkbox':
        return {
          blockType: field.blockType,
          defaultValue: Boolean(field.defaultValue),
          label: field.label ?? '',
          name: field.name,
          required: Boolean(field.required),
          width: field.width ?? 100,
        }
      case 'number':
        return {
          blockType: field.blockType,
          defaultValue: field.defaultValue ?? null,
          label: field.label ?? '',
          name: field.name,
          required: Boolean(field.required),
          width: field.width ?? 100,
        }
      default:
        return {
          blockType: field.blockType,
          defaultValue: 'defaultValue' in field ? (field.defaultValue ?? '') : '',
          label: field.label ?? '',
          name: field.name,
          required: Boolean(field.required),
          width: field.width ?? 100,
        }
    }
  })
}

export function getEditableFormEmails(emails: Form['emails']): EditableFormEmail[] {
  return (emails ?? []).map((email) => ({
    bcc: email.bcc ?? '',
    cc: email.cc ?? '',
    emailFrom: email.emailFrom ?? '',
    emailTo: email.emailTo ?? '',
    message: readLexicalText(email.message),
    replyTo: email.replyTo ?? '',
    subject: email.subject,
  }))
}

export function getEditableConfirmationMessage(form: Form | null) {
  return readLexicalText(form?.confirmationMessage)
}

export async function saveEditorialForm(
  payload: Payload,
  user: User,
  id: string,
  formData: FormData,
  req?: PayloadRequest,
) {
  const title = String(formData.get('title') ?? '').trim()
  const submitButtonLabel = toOptionalString(formData.get('submitButtonLabel'))
  const confirmationType: NonNullable<Form['confirmationType']> =
    String(formData.get('confirmationType') ?? 'message') === 'redirect' ? 'redirect' : 'message'
  const confirmationMessageText = String(formData.get('confirmationMessageText') ?? '').trim()
  const redirectUrl = String(formData.get('redirectUrl') ?? '').trim()
  const redirectPath =
    confirmationType === 'redirect' ? safeFormRedirectPath(redirectUrl || '/') : null
  if (confirmationType === 'redirect' && !redirectPath) {
    throw new Error('Redirect URL must be a local path beginning with /.')
  }
  const fields = parseJsonArray<EditableFormField>(formData.get('form.fields'), 'Formularfelder')
    .map((field, index) => sanitizeField(field, index))
    .filter(Boolean) as Form['fields']
  // Notification recipients stay read-only for roles without settings access, so
  // their submissions must not overwrite the stored addresses.
  const emails = userHasRole(user, trustredRoles.settings)
    ? (parseJsonArray<EditableFormEmail>(formData.get('form.emails'), 'Benachrichtigungen')
        .map((email) => sanitizeEmail(email))
        .filter(Boolean) as Form['emails'])
    : undefined

  const data = {
    confirmationMessage:
      confirmationType === 'message'
        ? createLexicalTextContent(
            confirmationMessageText ||
              'Danke für deine Nachricht. Wir haben die Übermittlung erhalten.',
          )
        : undefined,
    confirmationType,
    emails,
    fields,
    redirect: confirmationType === 'redirect' ? { url: redirectPath || '/' } : undefined,
    submitButtonLabel,
    title,
  }

  if (id !== 'new') {
    return payload.update({
      collection: 'forms',
      data,
      id: Number(id),
      req,
      overrideAccess: false,
      user,
    })
  }

  return payload.create({
    collection: 'forms',
    data,
    req,
    overrideAccess: false,
    user,
  })
}

export async function deleteEditorialForm(
  payload: Payload,
  user: User,
  id: number,
  req?: PayloadRequest,
) {
  if (!userHasRole(user, trustredRoles.settings)) throw new EditorialConflict('Keine Berechtigung.')
  const [draftReferences, pageReferences, submissions] = await Promise.all([
    payload.find({
      collection: 'pages',
      draft: true,
      req,
      overrideAccess: true,
      depth: 0,
      limit: 1,
      select: { title: true },
      where: { 'layout.form': { equals: id } },
    }),
    payload.count({
      collection: 'pages',
      user,
      req,
      overrideAccess: false,
      where: { 'layout.form': { equals: id } },
    }),
    payload.count({
      collection: 'form-submissions',
      // Submission access is limited to settings roles; the count only tells the
      // editor that stored data exists, it does not expose any of it.
      req,
      overrideAccess: true,
      where: { form: { equals: id } },
    }),
  ])

  if (pageReferences.totalDocs > 0 || draftReferences.totalDocs > 0) {
    throw new EditorialConflict(
      'Das Formular wird noch auf Seiten verwendet. Bitte entferne dort zuerst den Formular-Block.',
    )
  }

  if (submissions.totalDocs > 0) {
    throw new EditorialConflict(
      'Zu diesem Formular liegen bereits Einsendungen vor. Lösche das Formular erst, wenn die Einsendungen nicht mehr gebraucht werden.',
    )
  }

  return payload.delete({
    collection: 'forms',
    id,
    req,
    overrideAccess: false,
    user,
  })
}
