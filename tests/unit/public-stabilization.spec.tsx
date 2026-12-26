import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { safeTheme, validThemeColor } from '@/lib/trustred/theme'
import { checkWarningFreshness } from '@/lib/trustred/warnings'
import {
  createAcceptedAllCookieConsentState,
  createEssentialOnlyCookieConsentState,
  sanitizeCookieConsentState,
  readCookieConsentState,
  writeCookieConsentState,
} from '@/lib/trustred/cookie-consent'
import { IntakeForm } from '@/app/(frontend)/kurse/IntakeForm'
import { YouTubeConsentEmbed } from '@/components/trustred/YouTubeConsentEmbed'
import { ArchivePager } from '@/components/trustred/ArchivePager'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('degrades unreadable legacy brand colors and preserves readable values', () => {
  expect(
    safeTheme({ brandColor: '#ffffff', brandColorStrong: '#000000', surfaceColor: '#333333' }),
  ).toEqual({ '--brand-500': '#871d33', '--brand-700': '#000000', '--surface-page': '#f7f7f4' })
  expect(validThemeColor('#ffff00')).toBe(false)
  expect(validThemeColor('#00f')).toBe(false)
  expect(validThemeColor('#ffffff', true)).toBe(true)
})

it.each(['nina', 'dwd'] as const)('expires cached %s results even when empty', (provider) => {
  const snapshot = {
    entries: [],
    provider,
    fetchedAt: new Date(0).toISOString(),
    regionLabel: 'Test',
    sourceUrl: '',
    warningFeedState: 'available' as const,
    staleAfterSeconds: 900,
  }
  expect(checkWarningFreshness(snapshot, 899999)).toEqual(snapshot)
  expect(checkWarningFreshness(snapshot, 900000)).toMatchObject({
    warningFeedState: 'stale',
    fetchedAt: snapshot.fetchedAt,
  })
})

it('rejects invalid stored approval and revokes embeds if storage throws', () => {
  expect(
    sanitizeCookieConsentState({
      ...createAcceptedAllCookieConsentState(),
      preferences: { externalMedia: 'false' },
    }),
  ).toBeNull()
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new Error('blocked')
  })
  expect(readCookieConsentState()).toBeNull()
  const { container } = render(
    <>
      <YouTubeConsentEmbed title="Film" videoIdOrUrl="dQw4w9WgXcQ" />
      <button onClick={() => writeCookieConsentState(createAcceptedAllCookieConsentState())}>
        Ja
      </button>
      <button onClick={() => writeCookieConsentState(createEssentialOnlyCookieConsentState())}>
        Nein
      </button>
    </>,
  )
  expect(container.querySelector('iframe')).toBeNull()
  fireEvent.click(screen.getByText('Ja'))
  expect(container.querySelector('iframe')).toBeTruthy()
  fireEvent.click(screen.getByText('Nein'))
  expect(container.querySelector('iframe')).toBeNull()
})

it('retains paid checkout inputs after a rejected request and focuses the explanation', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response('Preis geändert', { status: 409 }))
  vi.stubGlobal('fetch', fetch)
  render(
    <IntakeForm action="paypal" label="Weiter">
      <input name="name" defaultValue="Test" />
    </IntakeForm>,
  )
  fireEvent.click(screen.getByRole('button'))
  const alert = await screen.findByRole('alert')
  expect(alert.textContent).toBe('Preis geändert')
  await waitFor(() => expect(document.activeElement).toBe(alert))
  expect(screen.getByDisplayValue('Test')).toBeTruthy()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(fetch.mock.calls[0][1].headers.Accept).toBe('application/json')
})

it('keeps archive filters on subsequent pages', () => {
  render(<ArchivePager archive={{ page: 3, totalPages: 22, year: '2026', category: 'brand' }} />)
  expect(screen.getByText('Weiter').getAttribute('href')).toBe('?seite=4&jahr=2026&art=brand')
})

it('refreshes changed terms without carrying forward consent', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('Preis geändert', { status: 409, headers: { 'X-Course-Refresh': '1' } }),
      ),
  )
  render(
    <IntakeForm action="paypal" label="Weiter">
      <input name="name" defaultValue="Test" />
      <input type="checkbox" name="consentAccepted" defaultChecked />
    </IntakeForm>,
  )
  fireEvent.click(screen.getByRole('button'))
  await screen.findByRole('alert')
  expect(refresh).toHaveBeenCalledOnce()
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false)
  expect(screen.getByDisplayValue('Test')).toBeTruthy()
})

it.each(['#ffffff', '#fefefe', '#222222', '#0000ff', '#ffff00', '#ff0000', '#00ff00'])(
  'keeps brand and surface contrast above 4.5:1 for %s',
  async (color) => {
    const { luminance } = await import('@/lib/trustred/theme')
    const palette = safeTheme({ brandColor: color, brandColorStrong: color, surfaceColor: color })
    for (const key of ['--brand-500', '--brand-700'] as const) {
      const dark = luminance(palette[key]) + 0.05
      expect(1.05 / dark).toBeGreaterThanOrEqual(4.5)
      expect((luminance(palette['--surface-page']) + 0.05) / dark).toBeGreaterThanOrEqual(4.5)
    }
  },
)
