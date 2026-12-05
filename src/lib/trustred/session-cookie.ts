import type { NextResponse } from 'next/server'

export const SESSION_COOKIE_NAME = 'payload-token'

type HeaderReader = {
  get(name: string): string | null
}

type SecureInput = {
  headers?: HeaderReader
  url?: URL
}

/**
 * All session cookies must agree on the Secure flag. A TLS-terminating proxy makes
 * `request.url` HTTP, so the forwarded protocol wins when it is present.
 */
export function sessionCookieIsSecure({ headers, url }: SecureInput = {}) {
  if (process.env.NODE_ENV !== 'production') {
    return false
  }

  const forwardedProto = headers?.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  if (forwardedProto) {
    return forwardedProto === 'https'
  }

  if (url) {
    return url.protocol === 'https:'
  }

  return (process.env.TRUSTRED_PUBLIC_ORIGIN ?? '').trim().startsWith('https://')
}

export function sessionCookieSettings(token: string, secure: boolean) {
  return {
    httpOnly: true,
    name: SESSION_COOKIE_NAME,
    path: '/',
    sameSite: 'lax' as const,
    secure,
    value: token,
  }
}

export function setSessionCookie(response: NextResponse, token: string, secure: boolean) {
  response.cookies.set(sessionCookieSettings(token, secure))
}

export function clearSessionCookie(response: NextResponse, secure: boolean) {
  response.cookies.set({ ...sessionCookieSettings('', secure), maxAge: 0 })
}
