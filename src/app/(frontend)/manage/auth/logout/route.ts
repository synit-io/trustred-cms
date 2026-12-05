import { NextResponse } from 'next/server'
import { handleEndpoints } from 'payload'

import { getPayloadClient } from '@/lib/trustred/cms'
import { logAuthEvent } from '@/lib/trustred/audit-logging'
import { clearSessionCookie, sessionCookieIsSecure } from '@/lib/trustred/session-cookie'
import { isSameOriginRequest } from '@/lib/trustred/request-security'

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) {
    return NextResponse.json(
      { errors: [{ message: 'Request origin is not allowed.' }] },
      { status: 403 },
    )
  }
  const payload = await getPayloadClient()
  const { user } = await payload.auth({ headers: request.headers })
  if (user) {
    const logoutResponse = await handleEndpoints({
      config: payload.config,
      request: new Request(new URL('/api/users/logout', request.url), {
        headers: request.headers,
        method: 'POST',
      }),
    })
    if (!logoutResponse.ok) {
      return NextResponse.json(
        { errors: [{ message: 'Session logout failed.' }] },
        { status: logoutResponse.status },
      )
    }
    logAuthEvent(payload, 'logout', { actorId: user.id })
  }
  const requestUrl = new URL(request.url)
  const response = NextResponse.json({ ok: true })
  clearSessionCookie(response, sessionCookieIsSecure({ headers: request.headers, url: requestUrl }))
  return response
}
