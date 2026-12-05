/**
 * Resolve the caller address for throttling.
 *
 * Forwarding headers are client-controlled unless a reverse proxy overwrites or
 * appends them. Operators opt in with TRUSTRED_TRUST_PROXY=true and only then is
 * the last `X-Forwarded-For` hop (the one their proxy appended) trusted. Without
 * that setting every request shares the unknown bucket, so callers must pair a
 * per-address limit with a global one.
 */

export const UNKNOWN_CLIENT_ADDRESS = 'unknown'

type HeaderReader = {
  get(name: string): string | null
}

export function trustsProxyHeaders() {
  return /^(1|true|yes|on)$/i.test(process.env.TRUSTRED_TRUST_PROXY?.trim() ?? '')
}

export function resolveClientAddress(headers: HeaderReader): string {
  if (!trustsProxyHeaders()) {
    return UNKNOWN_CLIENT_ADDRESS
  }

  const forwarded = headers.get('x-forwarded-for')
  if (forwarded) {
    const hops = forwarded
      .split(',')
      .map((hop) => hop.trim())
      .filter(Boolean)
    const closestHop = hops[hops.length - 1]
    if (closestHop) {
      return closestHop
    }
  }

  return headers.get('x-real-ip')?.trim() || UNKNOWN_CLIENT_ADDRESS
}

export function hasKnownClientAddress(address: string) {
  return address !== UNKNOWN_CLIENT_ADDRESS
}
