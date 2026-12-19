import { isCourseDemo } from './courses/demo'
import nodemailer, { type Transporter } from 'nodemailer'
import type { EmailAdapter, Payload } from 'payload'

import type { SiteSetting } from '@/payload-types'
import { decryptSMTPPassword } from '@/lib/trustred/smtp-credentials'

type RuntimeSMTPSettings = {
  fromAddress: string
  fromName: string
  host: string
  ignoreTLS: boolean
  password?: string
  port: number
  requireTLS: boolean
  secure: boolean
  skipVerify: boolean
  username?: string
}

const placeholderFromAddress = 'noreply@trustred.local'
const placeholderFromName = 'Trustred CMS'

let cachedTransport:
  | {
      key: string
      transporter: Transporter
    }
  | undefined
let lastKnownFromAddress = placeholderFromAddress
let lastKnownFromName = placeholderFromName
let warnedAboutMissingSMTP = false
let warnedAboutMissingRecipient = false

function normalizeSMTPSettings(settings: SiteSetting): RuntimeSMTPSettings | null {
  const smtp = settings.smtp

  if (!smtp?.enabled) {
    return null
  }

  const host = String(smtp.host ?? '').trim()
  const fromAddress =
    String(smtp.fromEmail ?? '').trim() || String(settings.contact?.email ?? '').trim()
  const fromName =
    String(smtp.fromName ?? '').trim() ||
    String(settings.siteName ?? '').trim() ||
    placeholderFromName

  if (!host || !fromAddress) {
    return null
  }

  const port = typeof smtp.port === 'number' && Number.isFinite(smtp.port) ? smtp.port : 587

  return {
    fromAddress,
    fromName,
    host,
    ignoreTLS: Boolean(smtp.ignoreTLS),
    password: smtp.password ? decryptSMTPPassword(smtp.password) : undefined,
    port,
    requireTLS: Boolean(smtp.requireTLS),
    secure: Boolean(smtp.secure),
    skipVerify: Boolean(smtp.skipVerify),
    username: String(smtp.username ?? '').trim() || undefined,
  }
}

async function loadSMTPSettings(payload: Payload) {
  const settings = (await payload.findGlobal({
    slug: 'site-settings',
  })) as SiteSetting

  return normalizeSMTPSettings(settings)
}

function getTransport(settings: RuntimeSMTPSettings) {
  const key = JSON.stringify(settings)

  if (cachedTransport?.key === key) {
    return cachedTransport.transporter
  }

  const transporter = nodemailer.createTransport({
    host: settings.host,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
    dnsTimeout: 10_000,
    port: settings.port,
    secure: settings.secure,
    ...(settings.username || settings.password
      ? {
          auth: {
            user: settings.username,
            pass: settings.password,
          },
        }
      : {}),
    ...(settings.ignoreTLS ? { ignoreTLS: true } : {}),
    ...(settings.requireTLS ? { requireTLS: true } : {}),
    tls: {
      rejectUnauthorized: !settings.skipVerify,
    },
  })

  cachedTransport = {
    key,
    transporter,
  }

  return transporter
}

function readRecipients(value: unknown) {
  const values = Array.isArray(value) ? value : String(value ?? '').split(',')
  return values.map((entry) => String(entry ?? '').trim()).filter(Boolean)
}

/** Header values must not be able to break out of the From line. */
function formatFrom(settings: RuntimeSMTPSettings) {
  const name = settings.fromName.replace(/[\r\n"]/g, ' ').trim()
  const address = settings.fromAddress.replace(/[\r\n<>]+/g, '').trim()
  return `"${name}" <${address}>`
}

async function deliver(
  message: Parameters<ReturnType<EmailAdapter>['sendEmail']>[0],
  payload: Payload,
) {
  const settings = await loadSMTPSettings(payload)

  if (!settings) {
    if (!warnedAboutMissingSMTP) {
      payload.logger.warn(
        'SMTP delivery is disabled or incomplete in site settings. Email sending is being skipped until SMTP is configured in /manage/settings.',
      )
      warnedAboutMissingSMTP = true
    }

    return { skipped: true }
  }

  const recipients = readRecipients(message.to)

  // Without a configured recipient the plugin falls back to the adapter's default
  // address, which is a placeholder. Skipping is better than sending into the void.
  if (
    recipients.length === 0 ||
    recipients.some((recipient) => recipient.includes('@trustred.local'))
  ) {
    if (!warnedAboutMissingRecipient) {
      payload.logger.warn(
        'A notification e-mail was skipped because no recipient address is configured.',
      )
      warnedAboutMissingRecipient = true
    }

    return { skipped: true }
  }

  warnedAboutMissingSMTP = false
  lastKnownFromAddress = settings.fromAddress
  lastKnownFromName = settings.fromName

  const transporter = getTransport(settings)

  return transporter.sendMail({
    ...message,
    from: formatFrom(settings),
    to: recipients,
  })
}

export const runtimeSMTPAdapter: EmailAdapter = ({ payload }) => ({
  get defaultFromAddress() {
    return lastKnownFromAddress
  },
  get defaultFromName() {
    return lastKnownFromName
  },
  name: 'trustred-runtime-smtp',
  async sendEmail(message) {
    if (isCourseDemo()) return { skipped: true }
    return deliver(message, payload)
  },
})
