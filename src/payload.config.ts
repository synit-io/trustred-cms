import { sqliteAdapter } from '@payloadcms/db-sqlite'
import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { nestedDocsPlugin } from '@payloadcms/plugin-nested-docs'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { lexicalEditor } from '@payloadcms/richtext-lexical'
import { s3Storage } from '@payloadcms/storage-s3'
import path from 'path'
import { APIError, buildConfig, type FieldAccess } from 'payload'
import { fileURLToPath } from 'url'
import sharp from 'sharp'

import { hasRole, trustredRoles, userHasRole } from './access/hasRole'
import { Crew } from './collections/Crew'
import { Equipment } from './collections/Equipment'
import { Events } from './collections/Events'
import { Faqs } from './collections/Faqs'
import { WarningPresets } from './collections/WarningPresets'
import { Users } from './collections/Users'
import { Media } from './collections/Media'
import { Operations } from './collections/Operations'
import { Pages } from './collections/Pages'
import { Posts } from './collections/Posts'
import { SiteSettings } from './globals/SiteSettings'
import { SetupState } from './globals/SetupState'
import { runtimeSMTPAdapter } from './lib/trustred/runtime-email-adapter'
import {
  getPayloadSecret,
  getPublicOrigin,
  validateStorageEnvironment,
} from './lib/trustred/environment'
import { getSiteTimeZone } from './lib/trustred/time'
import { auditLogging } from './lib/trustred/audit-logging'
import { findDuplicateFormFieldName } from './lib/trustred/form-field-names'
import type { User } from './payload-types'

const settingsOnlyFieldAccess: FieldAccess = ({ req }) =>
  userHasRole(req.user as User | null | undefined, trustredRoles.settings)

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

function toBoolean(value: string | undefined) {
  return ['1', 'true', 'yes', 'on'].includes(
    String(value ?? '')
      .trim()
      .toLowerCase(),
  )
}

function getStoragePlugin() {
  const bucket = process.env.S3_BUCKET?.trim()
  const endpoint = process.env.S3_ENDPOINT?.trim()
  const region = process.env.S3_REGION?.trim()
  const accessKeyId = process.env.S3_ACCESS_KEY_ID?.trim()
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY?.trim()

  if (!bucket || !region || !accessKeyId || !secretAccessKey) {
    return null
  }

  return s3Storage({
    bucket,
    collections: {
      media: true,
    },
    config: {
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
      endpoint: endpoint || undefined,
      forcePathStyle: toBoolean(process.env.S3_FORCE_PATH_STYLE),
      region,
    },
    disableLocalStorage: true,
    enabled: true,
  })
}

const configuredPayloadSecret = getPayloadSecret()
const publicOrigin = getPublicOrigin()
validateStorageEnvironment()
getSiteTimeZone()
const storagePlugin = getStoragePlugin()

export default buildConfig({
  admin: {
    user: Users.slug,
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  collections: [
    Users,
    Media,
    Pages,
    Posts,
    Events,
    Operations,
    Crew,
    Equipment,
    Faqs,
    WarningPresets,
  ],
  editor: lexicalEditor(),
  globals: [SiteSettings, SetupState],
  secret: configuredPayloadSecret,
  csrf: [publicOrigin],
  upload: { abortOnLimit: true, limits: { fileSize: 10 * 1024 * 1024 } },
  email: runtimeSMTPAdapter,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  db: sqliteAdapter({
    client: {
      url:
        process.env.DATABASE_URL || `file:${path.resolve(process.cwd(), 'data/trustred.sqlite')}`,
    },
    transactionOptions: {
      behavior: 'immediate',
    },
  }),
  sharp,
  plugins: [
    ...(storagePlugin ? [storagePlugin] : []),
    nestedDocsPlugin({
      collections: ['pages'],
      generateLabel: (_, currentDoc) =>
        String(currentDoc.title ?? currentDoc.navigationLabel ?? ''),
      generateURL: (docs, currentDoc) => {
        const pathParts = [...docs, currentDoc]
          .map((doc) => String(doc.slug ?? '').trim())
          .filter(Boolean)
          .filter((slug) => slug !== 'home')
          .filter((slug, index, array) => index === 0 || slug !== array[index - 1])

        return pathParts.length === 0 ? '/' : `/${pathParts.join('/')}`
      },
    }),
    seoPlugin({
      collections: ['pages', 'posts', 'events', 'equipment'],
      globals: ['site-settings'],
      uploadsCollection: 'media',
      generateTitle: ({ doc }) => String(doc?.title ?? doc?.siteName ?? ''),
      generateDescription: ({ doc }) =>
        String(doc?.summary ?? doc?.excerpt ?? doc?.taglinePrimary ?? doc?.title ?? ''),
    }),
    formBuilderPlugin({
      fields: {
        payment: false,
      },
      formOverrides: {
        access: {
          create: hasRole(trustredRoles.content),
          // Deleting a form removes its notification routing together with the
          // submissions it already received, so it needs settings access.
          delete: hasRole(trustredRoles.settings),
          read: hasRole(trustredRoles.content),
          update: hasRole(trustredRoles.content),
        },
        fields: ({ defaultFields }) => [
          // Only settings roles may change where notifications are delivered.
          ...defaultFields.map((field) => {
            if (field.type === 'array' && field.name === 'emails') {
              return {
                ...field,
                access: {
                  ...field.access,
                  create: settingsOnlyFieldAccess,
                  update: settingsOnlyFieldAccess,
                },
              }
            }

            return field
          }),
          {
            name: 'presetKey',
            type: 'text',
            admin: {
              hidden: true,
              readOnly: true,
            },
            index: true,
            // Built-in contact and join forms are addressed by this key, so renaming
            // a form in the editor no longer detaches it from the public page.
            unique: true,
          },
        ],
        hooks: {
          beforeValidate: [
            ({ data }) => {
              if (!Array.isArray(data?.fields)) return data
              const duplicate = findDuplicateFormFieldName(data.fields)
              if (duplicate) {
                throw new APIError(`Duplicate form field name: ${duplicate}`, 400)
              }
              return data
            },
          ],
        },
      },
      formSubmissionOverrides: {
        access: {
          create: () => false,
          delete: hasRole(trustredRoles.settings),
          read: hasRole(trustredRoles.settings),
          update: () => false,
        },
        fields: ({ defaultFields }) => [
          ...defaultFields,
          {
            name: 'requestFingerprint',
            type: 'text',
            admin: {
              hidden: true,
            },
            index: true,
          },
        ],
      },
    }),
    auditLogging,
  ],
})
