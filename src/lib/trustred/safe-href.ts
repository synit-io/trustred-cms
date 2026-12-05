const ALLOWED_PROTOCOLS = new Set(['http:', 'https:', 'mailto:', 'tel:'])

/**
 * Editors enter link targets as free text. Browsers execute `javascript:` and
 * `data:` URLs, so only relative paths, fragments and the four documented
 * protocols may reach an `href`.
 */
export function safeHref(value: string | null | undefined, fallback = '/') {
  const raw = String(value ?? '').trim()

  if (!raw) {
    return fallback
  }

  if (raw.startsWith('#')) {
    return raw
  }

  if (raw.startsWith('//') || raw.includes('\\')) {
    return fallback
  }

  if (raw.startsWith('/')) {
    return raw
  }

  try {
    const url = new URL(raw)
    return ALLOWED_PROTOCOLS.has(url.protocol) ? raw : fallback
  } catch {
    return fallback
  }
}
