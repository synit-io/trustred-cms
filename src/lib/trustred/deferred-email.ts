import { AsyncLocalStorage } from 'node:async_hooks'

/**
 * Form notification e-mails were being sent while the submission write transaction
 * was still open, so a slow SMTP server held the SQLite write lock. The adapter
 * queues messages during the write and the caller delivers them after the commit.
 *
 * AsyncLocalStorage keeps concurrent submissions from sharing a queue.
 */
const deferredEmailQueue = new AsyncLocalStorage<Array<() => Promise<unknown>>>()

export type DeferredEmails = {
  /** Send everything that was queued while the callback ran. */
  deliver: () => Promise<void>
  /** Forget queued messages, for example after a rollback. */
  discard: () => void
  result: unknown
}

export async function withDeferredEmails<T>(run: () => Promise<T>) {
  const queue: Array<() => Promise<unknown>> = []
  const result = await deferredEmailQueue.run(queue, run)

  return {
    deliver: async () => {
      const pending = queue.splice(0)
      for (const send of pending) {
        await send()
      }
    },
    discard: () => {
      queue.length = 0
    },
    result,
  } satisfies DeferredEmails & { result: T }
}

/** Returns true when the caller is inside `withDeferredEmails`. */
export function queueDeferredEmail(send: () => Promise<unknown>) {
  const queue = deferredEmailQueue.getStore()
  if (!queue) {
    return false
  }

  queue.push(send)
  return true
}
