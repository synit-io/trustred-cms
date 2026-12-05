import { createHash } from 'node:crypto'

import type { Payload, PayloadRequest, Plugin } from 'payload'

type AuditDetails = { address?: string; actorId?: number | string; email?: string; reason?: string }

export function hashForLog(value: string) {
  return createHash('sha256').update(value.trim().toLowerCase()).digest('hex').slice(0, 16)
}

/**
 * Internal writes (seeders, migrations, scheduled jobs) run without a request user.
 * Attributing them to `system` keeps the audit trail complete without pretending a
 * person performed the change.
 */
export function resolveAuditActor(req: Pick<PayloadRequest, 'context' | 'user'>) {
  if (req.user?.id !== undefined) {
    return { actorId: req.user.id, actorType: 'user' as const }
  }

  const contextActor = req.context?.actorId
  if (typeof contextActor === 'number' || typeof contextActor === 'string') {
    return { actorId: contextActor, actorType: 'service' as const }
  }

  return { actorId: null, actorType: 'system' as const }
}

export function logAuthEvent(
  payload: Payload,
  action: 'login' | 'login_denied' | 'login_failed' | 'login_locked' | 'logout',
  details: AuditDetails,
) {
  payload.logger.info(
    {
      action,
      actorId: details.actorId ?? null,
      addressHash: details.address ? hashForLog(details.address) : undefined,
      emailHash: details.email ? hashForLog(details.email) : undefined,
      event: 'audit',
      reason: details.reason,
    },
    'Authentication event',
  )
}

/** Emit mutation metadata only. Never log document bodies, passwords, or submission contents. */
export const auditLogging: Plugin = (config) => ({
  ...config,
  collections: config.collections?.map((collection) => ({
    ...collection,
    hooks: {
      ...collection.hooks,
      afterChange: [
        ...(collection.hooks?.afterChange ?? []),
        ({ doc, operation, req }) => {
          req.payload.logger.info(
            {
              ...resolveAuditActor(req),
              event: 'audit',
              collection: collection.slug,
              operation,
              documentId: doc.id,
            },
            'CMS document changed',
          )
          return doc
        },
      ],
      afterDelete: [
        ...(collection.hooks?.afterDelete ?? []),
        ({ doc, req }) => {
          req.payload.logger.info(
            {
              ...resolveAuditActor(req),
              event: 'audit',
              collection: collection.slug,
              operation: 'delete',
              documentId: doc.id,
            },
            'CMS document deleted',
          )
          return doc
        },
      ],
    },
  })),
  globals: config.globals?.map((global) => ({
    ...global,
    hooks: {
      ...global.hooks,
      afterChange: [
        ...(global.hooks?.afterChange ?? []),
        ({ doc, req }) => {
          req.payload.logger.info(
            {
              ...resolveAuditActor(req),
              event: 'audit',
              global: global.slug,
              operation: 'update',
            },
            'CMS settings changed',
          )
          return doc
        },
      ],
    },
  })),
})
