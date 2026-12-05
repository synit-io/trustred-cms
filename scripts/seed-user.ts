import 'dotenv/config'

import { createLocalReq, getPayload } from 'payload'

import config from '../src/payload.config'

const MINIMUM_PASSWORD_LENGTH = 12
const rejectedPasswords = new Set(['test-password-123', 'password', 'changeme', 'admin'])

async function main() {
  const email = process.env.TRUSTRED_EDITOR_EMAIL?.trim()
  const password = process.env.TRUSTRED_EDITOR_PASSWORD ?? ''

  // This script creates a super admin, so it must never fall back to a known
  // default account.
  if (!email || !password) {
    throw new Error(
      'Set TRUSTRED_EDITOR_EMAIL and TRUSTRED_EDITOR_PASSWORD before running scripts/seed-user.ts.',
    )
  }

  if (password.length < MINIMUM_PASSWORD_LENGTH) {
    throw new Error(
      `TRUSTRED_EDITOR_PASSWORD must contain at least ${MINIMUM_PASSWORD_LENGTH} characters.`,
    )
  }

  if (rejectedPasswords.has(password)) {
    throw new Error('TRUSTRED_EDITOR_PASSWORD must not be a well-known default password.')
  }

  const payload = await getPayload({ config })

  try {
    await payload.delete({
      collection: 'users',
      where: {
        email: {
          equals: email,
        },
      },
    })

    const req = await createLocalReq({ context: { trustedUserProvisioning: true } }, payload)
    await payload.create({
      collection: 'users',
      data: {
        displayName: 'Trustred Dev User',
        email,
        password,
        roles: ['super-admin'],
      },
      req,
    })

    console.log(`Seeded editorial user: ${email}`)
  } finally {
    await payload.destroy()
  }
}

void main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  },
)
