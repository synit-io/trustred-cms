/**
 * Normalise a redirect target that comes from a form definition.
 *
 * Only same-origin absolute paths are allowed. The value is re-parsed because URL
 * normalisation turns inputs such as `/..//evil.example` into `//evil.example`,
 * which browsers treat as a protocol-relative URL to another host.
 */
export function safeFormRedirectPath(value: string | null | undefined) {
  const raw = String(value ?? '').trim()

  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) {
    return null
  }

  // Control characters can truncate or rewrite the header a redirect is sent in.
  if (/[\u0000-\u001f\u007f]/.test(raw)) {
    return null
  }

  try {
    const url = new URL(raw, 'https://trustred.invalid')
    if (url.origin !== 'https://trustred.invalid') {
      return null
    }

    const { pathname } = url
    if (!pathname.startsWith('/') || pathname.startsWith('//')) {
      return null
    }

    return `${pathname}${url.search}${url.hash}`
  } catch {
    return null
  }
}
