import { pbkdf2 as pbkdf2Callback } from 'node:crypto'
import { promisify } from 'node:util'

import { NextResponse } from 'next/server'

import { getManagementAccess } from '@/access/courses'
import { demoDatabase, isDisposableDemo } from '@/lib/trustred/courses/demo'
import { getPayloadClient } from '@/lib/trustred/cms'
import { hasKnownClientAddress, resolveClientAddress } from '@/lib/trustred/client-address'
import { logAuthEvent } from '@/lib/trustred/audit-logging'
import {
  clearSessionCookie,
  sessionCookieIsSecure,
  setSessionCookie,
} from '@/lib/trustred/session-cookie'
import { consumeRateLimit, resetRateLimit } from '@/lib/trustred/rate-limit'
import { isSameOriginRequest } from '@/lib/trustred/request-security'

const pbkdf2 = promisify(pbkdf2Callback)

const ATTEMPT_WINDOW_MS = 15 * 60 * 1000
const MAX_ATTEMPTS_PER_ADDRESS = 10
const MAX_ATTEMPTS_GLOBAL = 50

/** Mirror Payload's password hashing cost so unknown accounts are not visibly faster. */
async function padFailedLoginTiming(password: string) {
  await pbkdf2(password, 'trustred-login-padding', 600_000, 32, 'sha256')
}

function rateLimitedResponse(retryAfterSeconds: number) {
  return NextResponse.json(
    {
      errors: [
        {
          message: `Zu viele Anmeldeversuche. Bitte in ${Math.ceil(retryAfterSeconds / 60)} Minuten erneut versuchen.`,
        },
      ],
    },
    { headers: { 'Retry-After': String(retryAfterSeconds) }, status: 429 },
  )
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { errors: [{ message: 'Request origin is not allowed.' }] },
      { status: 403 },
    )
  }

  const requestUrl = new URL(request.url)
  const secureCookie = sessionCookieIsSecure({ headers: request.headers, url: requestUrl })
  const clientAddress = resolveClientAddress(request.headers)
  const addressKey = `login:address:${clientAddress}`

  const globalLimit = consumeRateLimit('login:global', MAX_ATTEMPTS_GLOBAL, ATTEMPT_WINDOW_MS)
  if (!globalLimit.allowed) {
    return rateLimitedResponse(globalLimit.retryAfterSeconds)
  }

  if (hasKnownClientAddress(clientAddress)) {
    const addressLimit = consumeRateLimit(addressKey, MAX_ATTEMPTS_PER_ADDRESS, ATTEMPT_WINDOW_MS)
    if (!addressLimit.allowed) {
      return rateLimitedResponse(addressLimit.retryAfterSeconds)
    }
  }

  const native =
    request.headers.get('content-type')?.split(';')[0] === 'application/x-www-form-urlencoded'
  let credentials: unknown
  try {
    credentials = native ? Object.fromEntries(await request.formData()) : await request.json()
  } catch {
    return NextResponse.json({ errors: [{ message: 'Invalid login request.' }] }, { status: 400 })
  }

  if (
    native &&
    isDisposableDemo() &&
    credentials &&
    typeof credentials === 'object' &&
    'demo' in credentials &&
    credentials.demo === 'start'
  ) {
    demoDatabase()
    // Authenticate the disposable fixture through the ordinary login and session checks.
    credentials = { email: 'demo@example.test', password: process.env.TRUSTRED_DEMO_LOGIN }
  }

  if (
    !credentials ||
    typeof credentials !== 'object' ||
    !('email' in credentials) ||
    typeof credentials.email !== 'string' ||
    !('password' in credentials) ||
    typeof credentials.password !== 'string'
  ) {
    return NextResponse.json({ errors: [{ message: 'Invalid login request.' }] }, { status: 400 })
  }

  const email = String(credentials.email ?? '')
    .trim()
    .toLowerCase()
  const password = String(credentials.password ?? '')

  try {
    const payload = await getPayloadClient()
    const result = await payload.login({
      collection: 'users',
      data: { email, password },
    })

    if (!result.token) {
      await padFailedLoginTiming(password)
      logAuthEvent(payload, 'login_failed', { address: clientAddress, email, reason: 'no_token' })
      return NextResponse.json(
        { errors: [{ message: 'The email or password provided is incorrect.' }] },
        { status: 401 },
      )
    }

    const { landing } = await getManagementAccess(payload, result.user)
    if (!landing) {
      const response = NextResponse.json(
        {
          errors: [{ message: 'User is authenticated but cannot access the editorial dashboard.' }],
        },
        { status: 403 },
      )
      clearSessionCookie(response, secureCookie)
      logAuthEvent(payload, 'login_denied', {
        address: clientAddress,
        actorId: result.user?.id,
        reason: 'missing_role',
      })
      return response
    }

    const response = native
      ? new NextResponse(null, { status: 303, headers: { Location: landing } })
      : NextResponse.json({
          ok: true,
          redirectTo: landing,
          user: result.user,
        })
    response.headers.set('Cache-Control', 'no-store')
    setSessionCookie(response, result.token, secureCookie)
    resetRateLimit(addressKey)
    logAuthEvent(payload, 'login', { address: clientAddress, actorId: result.user?.id })

    return response
  } catch (error) {
    const payload = await getPayloadClient()
    const name = error instanceof Error ? error.name : 'UnknownError'

    if (name === 'LockedAuth') {
      logAuthEvent(payload, 'login_locked', { address: clientAddress, email })
      return rateLimitedResponse(10 * 60)
    }

    if (name === 'AuthenticationError' || name === 'ValidationError') {
      await padFailedLoginTiming(password)
      logAuthEvent(payload, 'login_failed', { address: clientAddress, email })
      return NextResponse.json(
        { errors: [{ message: 'The email or password provided is incorrect.' }] },
        { status: 401 },
      )
    }

    payload.logger.error({ event: 'audit', action: 'login_error' }, 'Login failed')
    return NextResponse.json(
      {
        errors: [
          { message: 'Die Anmeldung ist derzeit nicht möglich. Bitte später erneut versuchen.' },
        ],
      },
      { status: 503 },
    )
  }
}
