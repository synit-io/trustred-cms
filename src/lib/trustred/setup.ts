import { createHash, timingSafeEqual } from 'node:crypto'

import { createLocalReq, type Payload, type PayloadRequest } from 'payload'

import { trustredRoles, userHasRole } from '@/access/hasRole'
import { defaultHomePage } from '@/lib/trustred/defaults'
import {
  hasKnownClientAddress,
  UNKNOWN_CLIENT_ADDRESS,
} from '@/lib/trustred/client-address'
import { consumeRateLimit } from '@/lib/trustred/rate-limit'
import type { Page, User } from '@/payload-types'

export type SetupStep = 'admin' | 'site' | 'contact' | 'appearance' | 'mail' | 'done'

export const setupSteps: SetupStep[] = ['admin', 'site', 'contact', 'appearance', 'mail', 'done']

export function normalizeSetupStep(
  value: string | string[] | undefined,
  hasUsers: boolean,
): SetupStep {
  const candidate = Array.isArray(value) ? value[0] : value
  if (candidate && setupSteps.includes(candidate as SetupStep)) {
    if (!hasUsers && candidate !== 'admin') {
      return 'admin'
    }
    return candidate as SetupStep
  }

  return hasUsers ? 'site' : 'admin'
}

export async function countUsers(payload: Payload, req?: PayloadRequest) {
  const result = await payload.find({
    collection: 'users',
    depth: 0,
    limit: 1,
    overrideAccess: true,
    req,
  })

  return result.totalDocs
}

export async function getSetupState(payload: Payload) {
  try {
    return await payload.findGlobal({
      slug: 'setup-state',
      overrideAccess: true,
    })
  } catch (error) {
    // Reporting "not started" would send visitors into the wizard when the
    // database is simply unreachable.
    payload.logger.error({ err: error }, 'Could not read the setup state')
    throw error
  }
}

export function canUseSetup(user: User | null | undefined, hasUsers: boolean) {
  if (!hasUsers) {
    return true
  }

  return userHasRole(user, trustredRoles.settings)
}

export async function markSetupInProgress(payload: Payload, currentStep: SetupStep) {
  await payload.updateGlobal({
    slug: 'setup-state',
    data: {
      currentStep,
      status: 'in_progress',
      version: 1,
    },
    overrideAccess: true,
  })
}

export async function markSetupSkipped(payload: Payload, user: User) {
  await payload.updateGlobal({
    slug: 'setup-state',
    data: {
      currentStep: 'done',
      skippedAt: new Date().toISOString(),
      status: 'skipped',
      version: 1,
    },
    overrideAccess: false,
    user,
  })
}

export async function markSetupCompleted(payload: Payload, user: User) {
  await payload.updateGlobal({
    slug: 'setup-state',
    data: {
      completedAt: new Date().toISOString(),
      completedBy: user.id,
      currentStep: 'done',
      status: 'completed',
      version: 1,
    },
    overrideAccess: false,
    user,
  })
}

const SETUP_ATTEMPT_WINDOW_MS = 15 * 60 * 1000

export async function createInitialAdmin(
  payload: Payload,
  formData: FormData,
  clientAddress = UNKNOWN_CLIENT_ADDRESS,
) {
  if (hasKnownClientAddress(clientAddress)) {
    const addressLimit = consumeRateLimit(
      `setup-token:address:${clientAddress}`,
      5,
      SETUP_ATTEMPT_WINDOW_MS,
    )
    if (!addressLimit.allowed) {
      throw new Error(
        `Zu viele Versuche mit dem Setup-Token. Bitte in ${Math.ceil(addressLimit.retryAfterSeconds / 60)} Minuten erneut versuchen.`,
      )
    }
  }

  if (!consumeRateLimit('setup-token:global', 20, SETUP_ATTEMPT_WINDOW_MS).allowed) {
    throw new Error(
      'Zu viele Versuche mit dem Setup-Token. Bitte später erneut versuchen.',
    )
  }

  verifySetupToken(String(formData.get('admin.setupToken') ?? ''))

  const email = String(formData.get('admin.email') ?? '')
    .trim()
    .toLowerCase()
  const password = String(formData.get('admin.password') ?? '')
  const displayName = String(formData.get('admin.displayName') ?? '').trim()

  if (!email || !password || !displayName) {
    throw new Error('Name, E-Mail und Passwort sind Pflichtfelder.')
  }

  const transactionID = await payload.db.beginTransaction({ behavior: 'immediate' })
  if (transactionID === null) {
    throw new Error('Database transactions must be enabled for initial setup.')
  }

  const req = await createLocalReq({ context: { initialAdminBootstrap: true } }, payload)
  req.transactionID = transactionID

  try {
    const existingUsers = await countUsers(payload, req)
    if (existingUsers > 0) {
      throw new Error('Initial admin can only be created while no users exist.')
    }

    const user = (await payload.create({
      collection: 'users',
      data: {
        displayName,
        email,
        password,
        roles: ['super-admin'],
      },
      overrideAccess: true,
      req,
    })) as User

    await payload.db.commitTransaction(transactionID)
    return user
  } catch (error) {
    await payload.db.rollbackTransaction(transactionID)
    throw error
  }
}

function verifySetupToken(providedToken: string) {
  const configuredToken = process.env.SETUP_TOKEN?.trim()
  // The host's startup instructions contain only a verifier for the random browser code.
  const verifier = process.env.SETUP_TOKEN_SHA256
  if (verifier !== undefined) {
    if (configuredToken || !/^[a-f0-9]{64}$/.test(verifier)) {
      throw new Error('SETUP_TOKEN_SHA256 must be valid and configured alone.')
    }
    const digest = createHash('sha256').update(providedToken.trim()).digest()
    if (!timingSafeEqual(Buffer.from(verifier, 'hex'), digest)) {
      throw new Error('Setup token is invalid.')
    }
    return
  }
  if (!configuredToken) {
    throw new Error('SETUP_TOKEN must be configured before initial setup.')
  }

  const expected = Buffer.from(configuredToken)
  const provided = Buffer.from(providedToken.trim())
  if (expected.length !== provided.length || !timingSafeEqual(expected, provided)) {
    throw new Error('Setup token is invalid.')
  }
}

async function createUploadedHeroImage(payload: Payload, user: User, formData: FormData) {
  const upload = formData.get('heroImageUpload')

  if (!(upload instanceof File) || upload.size === 0) {
    return undefined
  }

  const alt =
    String(formData.get('heroImageAlt') ?? '').trim() || upload.name.replace(/\.[^.]+$/, '')

  const media = await payload.create({
    collection: 'media',
    data: {
      alt,
      category: 'general',
    },
    file: {
      data: Buffer.from(await upload.arrayBuffer()),
      mimetype: upload.type,
      name: upload.name,
      size: upload.size,
    },
    overrideAccess: false,
    user,
  } as never)

  return media.id as number
}

export async function saveHomepageHero(payload: Payload, user: User, formData: FormData) {
  const heroImage = await createUploadedHeroImage(payload, user, formData)
  const headline = String(formData.get('hero.headline') ?? '').trim()
  const copy = String(formData.get('hero.copy') ?? '').trim()

  const homeResult = await payload.find({
    collection: 'pages',
    depth: 0,
    limit: 1,
    overrideAccess: false,
    user,
    where: {
      slug: {
        equals: 'home',
      },
    },
  })
  const existingHome = homeResult.docs[0] as Page | undefined
  const currentLayout = (
    existingHome?.layout?.length ? existingHome.layout : defaultHomePage.layout
  ) as Page['layout']
  const nextLayout = currentLayout.map((block, index) => {
    if (index !== 0 || block.blockType !== 'hero') {
      return block
    }

    return {
      ...block,
      ...(copy ? { copy } : {}),
      ...(headline ? { headline } : {}),
      ...(heroImage ? { heroImage } : {}),
    }
  })

  if (existingHome) {
    return payload.update({
      collection: 'pages',
      data: {
        layout: nextLayout,
      },
      id: existingHome.id,
      overrideAccess: false,
      user,
    })
  }

  return payload.create({
    collection: 'pages',
    data: {
      _status: 'published',
      layout: nextLayout,
      navigationLabel: defaultHomePage.navigationLabel,
      navigationOrder: defaultHomePage.navigationOrder,
      showInNavigation: defaultHomePage.showInNavigation,
      slug: 'home',
      title: defaultHomePage.title,
    },
    overrideAccess: false,
    user,
  })
}
