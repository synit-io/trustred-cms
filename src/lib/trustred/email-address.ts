const ADDRESS_PATTERN = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

/** Strips an optional display name, as in `Wehr <info@example.org>`. */
function extractAddress(value: string) {
  const trimmed = value.trim()
  const displayNameMatch = /<([^<>]+)>$/.exec(trimmed)

  return (displayNameMatch ? displayNameMatch[1] : trimmed).trim()
}

export function isValidEmailAddress(value: string) {
  return ADDRESS_PATTERN.test(extractAddress(value))
}

/**
 * Accepts a single address or a `,`/`;` separated recipient list and returns the
 * normalised addresses together with the entries that cannot be used.
 */
export function parseEmailAddressList(value: string) {
  const entries = value
    .split(/[,;]/)
    .map((entry) => entry.trim())
    .filter(Boolean)

  return {
    addresses: entries.filter((entry) => isValidEmailAddress(entry)),
    invalid: entries.filter((entry) => !isValidEmailAddress(entry)),
  }
}

/** Sender and recipient addresses may carry a display name. */
export function isValidSenderAddress(value: string) {
  return isValidEmailAddress(value)
}
