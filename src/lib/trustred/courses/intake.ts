import { APIError } from 'payload'
import type { RegistrationInput } from './registration'

export const registrationFields = {
  firstName: 100,
  lastName: 100,
  street: 200,
  houseNumber: 30,
  postalCode: 20,
  city: 100,
  email: 254,
  phone: 50,
}

function invalid(): never {
  throw new APIError('Bitte prüfe deine Angaben und die Einwilligung.', 400)
}

// One plain mailbox. Keep aliases (including + tags) intact.
export function parseMailbox(value: string) {
  const mailbox = value.trim().toLowerCase()
  const [local, domain, extra] = mailbox.split('@')
  if (
    mailbox.length > 254 ||
    !domain ||
    extra !== undefined ||
    !local ||
    local.length > 64 ||
    !/^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/.test(local)
  )
    invalid()
  const labels = domain.split('.')
  if (
    labels.length < 2 ||
    labels.some((label) => label.length > 63 || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label))
  )
    invalid()
  return mailbox
}

export function validateRegistration(input: RegistrationInput): RegistrationInput {
  if (input.consentAccepted !== true) invalid()
  const read = (key: keyof typeof registrationFields) => {
    const raw = input[key] ?? ''
    if (typeof raw !== 'string') invalid()
    const value = raw.trim()
    if (
      (!value && key !== 'phone') ||
      value.length > registrationFields[key] ||
      /[\r\n\0]/.test(value)
    )
      invalid()
    return value
  }
  return {
    firstName: read('firstName'),
    lastName: read('lastName'),
    street: read('street'),
    houseNumber: read('houseNumber'),
    postalCode: read('postalCode'),
    city: read('city'),
    phone: read('phone'),
    email: parseMailbox(read('email')),
    consentAccepted: true,
    ...(input.disclosureVersion ? { disclosureVersion: input.disclosureVersion } : {}),
  }
}

export function courseNumber(value: string) {
  if (value.length > 100 || !/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    invalid()
  return Number(value)
}

export async function readCourseBody(request: Request) {
  const limit = 64 * 1024
  if (
    request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !==
    'application/x-www-form-urlencoded'
  )
    invalid()
  const oversized = () => new APIError('Anfrage ist zu groß.', 413)
  if (Number(request.headers.get('content-length')) > limit) throw oversized()
  const reader = request.body?.getReader()
  if (!reader) invalid()
  const decoder = new TextDecoder()
  let bytes = 0
  let body = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.byteLength
    if (bytes > limit) {
      await reader.cancel()
      throw oversized()
    }
    body += decoder.decode(value, { stream: true })
  }
  return new URLSearchParams(body + decoder.decode())
}

export function parseCourseForm(
  form: URLSearchParams,
  action: 'create' | 'resend' | 'confirm' | 'paypal',
) {
  const allowed = action === 'confirm' ? ['token'] : ['courseId', 'website', 'email']
  if (action === 'paypal') allowed.push('amountCents', 'currency')
  if (action === 'create' || action === 'paypal')
    allowed.push(...Object.keys(registrationFields), 'consentAccepted', 'disclosureVersion')
  const seen = new Set<string>()
  for (const key of form.keys()) {
    if (!allowed.includes(key) || seen.has(key)) invalid()
    seen.add(key)
  }
  const get = (key: string) => form.get(key) ?? ''
  if (action === 'confirm') {
    const token = get('token')
    if (!token || token.length > 256) invalid()
    return { action, token } as const
  }
  const courseId = courseNumber(get('courseId'))
  const email = parseMailbox(get('email'))
  const bot = !!get('website')
  if (action === 'resend') return { action, courseId, email, bot } as const
  const input = validateRegistration({
    firstName: get('firstName'),
    lastName: get('lastName'),
    street: get('street'),
    houseNumber: get('houseNumber'),
    postalCode: get('postalCode'),
    city: get('city'),
    email,
    phone: get('phone'),
    disclosureVersion: get('disclosureVersion'),
    consentAccepted: get('consentAccepted') === 'on',
  })
  if (action === 'paypal') {
    const amountCents = courseNumber(get('amountCents'))
    const currency = get('currency')
    if (!/^[A-Z]{3}$/.test(currency)) invalid()
    return { action, courseId, email, input, bot, quote: { amountCents, currency } } as const
  }
  return { action, courseId, email, input, bot } as const
}
