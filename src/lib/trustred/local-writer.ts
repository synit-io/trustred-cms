import type { Payload } from 'payload'

// A failed, overlapping libSQL writer can invalidate a subsequent commit on
// the same client. Serialize local course and event writers before BEGIN. SQLite still
// arbitrates across processes. Nested operations share their parent's lock.
const writers = new WeakMap<Payload, Promise<void>>()

export async function withLocalWriter<T>(payload: Payload, work: () => Promise<T>): Promise<T> {
  const previous = writers.get(payload)
  let release!: () => void
  const promise = new Promise<void>((resolve) => {
    release = resolve
  })
  writers.set(payload, promise)
  try {
    await previous
    return await work()
  } finally {
    if (writers.get(payload) === promise) writers.delete(payload)
    release()
  }
}
