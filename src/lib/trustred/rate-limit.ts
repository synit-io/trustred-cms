/**
 * In-memory sliding-window limiter for single-instance deployments.
 *
 * State lives in the Node process. Behind multiple replicas each instance keeps
 * its own counters, so the effective limit scales with the replica count.
 */

type Bucket = {
  hits: number[]
  windowMs: number
}

const buckets = new Map<string, Bucket>()
const MAX_BUCKETS = 10_000
const MAX_WINDOW_MS = 24 * 60 * 60 * 1000

export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number }

function prune(now: number) {
  for (const [key, bucket] of buckets) {
    const lastHit = bucket.hits[bucket.hits.length - 1] ?? 0
    if (lastHit < now - MAX_WINDOW_MS) {
      buckets.delete(key)
    }
  }
}

/** Count one attempt against `key` and report whether it is within the limit. */
export function consumeRateLimit(
  key: string,
  limit: number,
  windowMs: number,
  now = Date.now(),
): RateLimitResult {
  const bucket = buckets.get(key)
  const hits = (bucket?.hits ?? []).filter((hit) => hit > now - windowMs)

  if (hits.length >= limit) {
    buckets.set(key, { hits, windowMs })
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((hits[0] + windowMs - now) / 1000)),
    }
  }

  hits.push(now)
  buckets.set(key, { hits, windowMs })

  if (buckets.size > MAX_BUCKETS) {
    prune(now)
  }

  return { allowed: true }
}

/** Drop a bucket after a successful attempt so failures do not accumulate forever. */
export function resetRateLimit(key: string) {
  buckets.delete(key)
}

/** Test helper: forget every bucket. */
export function clearRateLimits() {
  buckets.clear()
}
