import { afterEach, describe, expect, it, vi } from 'vitest'

const cache = vi.hoisted(() => new Map<string, unknown>())

vi.mock('next/cache', () => ({
  revalidateTag: vi.fn(),
  unstable_cache:
    (callback: (...args: unknown[]) => Promise<unknown>, parts: string[]) =>
    async (...args: unknown[]) => {
      const key = JSON.stringify([parts, args])
      if (!cache.has(key)) cache.set(key, await callback(...args))
      return cache.get(key)
    },
}))

import { getWarningSnapshotFromConfig } from '@/lib/trustred/warnings'

describe('warning provider fallback', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
    cache.clear()
  })

  it.each(['dwd', 'nina'] as const)(
    'ages cached empty %s results until a new retrieval',
    async (provider) => {
      vi.useFakeTimers({ toFake: ['Date'] })
      const start = Date.parse('2026-01-01T10:00:00Z')
      vi.setSystemTime(start)
      vi.stubGlobal(
        'fetch',
        async () =>
          new Response(provider === 'dwd' ? 'warnWetter.loadWarnings({"warnings":{}});' : '[]'),
      )
      const read = () =>
        getWarningSnapshotFromConfig({
          provider,
          ninaArs: '110000000000',
          dwdRegionIds: [{ regionId: '123' }],
        })
      const first = await read()
      expect(first?.warningFeedState).toBe('available')
      const expires = start + first!.staleAfterSeconds * 1000
      vi.setSystemTime(expires - 1)
      expect((await read())?.warningFeedState).toBe('available')
      vi.setSystemTime(expires)
      expect(await read()).toMatchObject({
        warningFeedState: 'stale',
        sourceState: 'degraded',
        fetchedAt: first!.fetchedAt,
      })
      cache.clear()
      expect(await read()).toMatchObject({
        fetchedAt: new Date(expires).toISOString(),
        warningFeedState: 'available',
      })
    },
  )

  it.each(['dwd', 'nina'] as const)('degrades when %s rejects asynchronously', async (provider) => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('provider unavailable')))

    const snapshot = await getWarningSnapshotFromConfig({
      provider,
      ...(provider === 'nina'
        ? { ninaArs: '110000000000' }
        : { dwdRegionIds: [{ regionId: '123' }] }),
    })

    // Keep transport errors out of the public warning snapshot.
    expect(snapshot).toMatchObject({
      entries: [],
      provider,
      sourceState: 'degraded',
      status: 'error',
      warningFeedState: 'unavailable',
    })
    expect(snapshot?.updatedAt).toBeUndefined()
    expect(String(snapshot?.note ?? '')).not.toContain('provider unavailable')
  })
})
