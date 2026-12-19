export const isHexColor = (value: string) => /^#[0-9a-f]{6}$/i.test(value)

export function luminance(hex: string) {
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const channel = parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255
    return (
      sum + weight * (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)
    )
  }, 0)
}

// Brand colors also serve as text on pale surfaces. A white foreground
// alone cannot rescue light colors in links, chips and outlined controls.
export function validThemeColor(value: string, surface = false) {
  return isHexColor(value) && (surface ? luminance(value) >= 0.85 : luminance(value) <= 0.14)
}

export function safeTheme(theme: {
  brandColor?: string | null
  brandColorStrong?: string | null
  surfaceColor?: string | null
}) {
  const color = (value: string | null | undefined, fallback: string, surface = false) =>
    value && validThemeColor(value, surface) ? value : fallback
  return {
    '--brand-500': color(theme.brandColor, '#871d33'),
    '--brand-700': color(theme.brandColorStrong, '#6d1729'),
    '--surface-page': color(theme.surfaceColor, '#f7f7f4', true),
  }
}
