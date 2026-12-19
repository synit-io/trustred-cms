import { withLocalWriter } from './local-writer'
import { randomUUID } from 'node:crypto'
import { readdir, unlink } from 'node:fs/promises'
import path from 'node:path'
import {
  APIError,
  ValidationError,
  createLocalReq,
  type Payload,
  type PayloadRequest,
  type Plugin,
} from 'payload'
import type { User } from '@/payload-types'
import type { EditorialCollectionSlug } from './editorial'

// Capture only the storage plugin's cleanup hook. Calling the whole delete
// pipeline after rollback could delete a different record reusing the same ID.
export function withInlineStorageRollback(storage: Plugin): Plugin {
  return async (config) => {
    const previous = new Set(
      config.collections?.find((c) => c.slug === 'media')?.hooks?.afterDelete,
    )
    const result = await storage(config)
    const hooks = result.collections?.find((c) => c.slug === 'media')?.hooks
    const added = hooks?.afterDelete?.filter((hook) => !previous.has(hook))
    if (!hooks || added?.length !== 1)
      throw new Error('Cannot identify the media storage cleanup hook')
    const [cleanup] = added
    hooks.afterChange = [
      ({ operation, doc, req, collection, context }) => {
        const { inlineUploadPrefix: prefix, inlineCleanup } = req.context
        if (
          operation === 'create' &&
          typeof prefix === 'string' &&
          Array.isArray(inlineCleanup) &&
          typeof doc.filename === 'string' &&
          doc.filename.startsWith(prefix)
        ) {
          inlineCleanup.push(() => cleanup({ id: doc.id, doc, req, collection, context }))
        }
        return doc
      },
      ...(hooks.afterChange ?? []),
    ]
    return result
  }
}

export class EditorialConflict extends APIError {
  constructor(
    message = 'Der Eintrag wurde inzwischen geändert. Vergleiche die aktuelle Version in einem neuen Tab. Deine Eingaben bleiben hier erhalten.',
  ) {
    super(message, 409)
  }
}

export function requireDeleteConfirmation(data: FormData, id: number) {
  if (data.get('confirmDelete') !== String(id))
    throw new EditorialConflict('Bitte bestätige das Löschen.')
}

export async function editorialFeedback(write: () => Promise<unknown>) {
  try {
    await write()
  } catch (error) {
    if (error instanceof ValidationError)
      return (
        'Bitte prüfe diese Felder: ' +
        error.data.errors
          .map(({ path, label }) => (typeof label === 'string' ? label : path))
          .join(', ')
      )
    if (error instanceof EditorialConflict) return error.message
    if (error instanceof APIError && error.status === 403)
      return 'Keine Berechtigung. Bitte prüfe deinen Zugang.'
    return 'Speichern oder Löschen fehlgeschlagen. Prüfe Pflichtfelder, Verweise und den aktuellen Stand vor einem erneuten Versuch.'
  }
}

type Target = {
  collection: EditorialCollectionSlug | 'forms' | 'site-settings' | 'media'
  id: number | null
  revision: unknown
}

// Hold the SQLite writer lock from the revision read through the parent write.
// The caller supplies the revision from the server-rendered action closure.
export async function editorialWrite<T>(
  payload: Payload,
  user: User,
  target: Target,
  work: (req: PayloadRequest) => Promise<T>,
) {
  const write = () => runEditorialWrite(payload, user, target, work)
  return target.collection === 'events' ? withLocalWriter(payload, write) : write()
}

async function runEditorialWrite<T>(
  payload: Payload,
  user: User,
  target: Target,
  work: (req: PayloadRequest) => Promise<T>,
) {
  const req = await createLocalReq({ user }, payload)
  const transactionID = await payload.db.beginTransaction({ behavior: 'immediate' })
  if (transactionID === null) throw new Error('Editorial changes require transactions')
  req.transactionID = transactionID
  const prefix = 'inline-' + randomUUID() + '-'
  const cleanup: Array<() => Promise<unknown>> = []
  req.context.inlineCleanup = cleanup
  req.context.inlineUploadPrefix = prefix
  const { collection, id, revision } = target
  let committing = false
  try {
    // Session roles can predate an administrator revoking access.
    const actor = await payload.findByID({
      collection: 'users',
      id: user.id,
      depth: 0,
      req,
      overrideAccess: true,
      select: { roles: true },
      disableErrors: true,
    })
    if (!actor || JSON.stringify(actor.roles) !== JSON.stringify(user.roles))
      throw new APIError('Keine Berechtigung.', 403)
    const options = { overrideAccess: false, user, req, depth: 0 }
    if (id !== null) {
      const current =
        collection === 'site-settings'
          ? await payload.findGlobal({ ...options, slug: collection })
          : await payload.findByID({
              ...options,
              collection,
              id,
              draft: collection === 'posts' || collection === 'pages',
            })
      if (current.updatedAt !== revision) throw new EditorialConflict()
    }
    const result = await work(req)
    committing = true
    await payload.db.commitTransaction(transactionID)
    return result
  } catch (error) {
    // Payload may already have rolled back after a failed nested write.
    if (!committing) {
      if (req.transactionID) await payload.db.rollbackTransaction(transactionID)
      if (req.context.inlineUploadCount) {
        const directory = payload.collections.media.config.upload
        if (directory && directory.staticDir && !directory.disableLocalStorage) {
          try {
            for (const name of await readdir(directory.staticDir)) {
              if (name.startsWith(prefix)) await unlink(path.join(directory.staticDir, name))
            }
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code !== 'ENOENT')
              payload.logger.error({ prefix }, 'Check failed inline upload cleanup')
          }
        } else {
          const results = await Promise.allSettled(cleanup.map(async (remove) => remove()))
          if (
            results.some((result) => result.status === 'rejected') ||
            results.length !== req.context.inlineUploadCount
          ) {
            payload.logger.error({ prefix }, 'Reconcile failed remote inline upload')
          }
        }
      }
    } else
      payload.logger.error({ prefix }, 'Check uncertain editorial commit before cleaning up files')
    throw error
  }
}
