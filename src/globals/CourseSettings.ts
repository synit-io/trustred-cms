import { APIError, type GlobalConfig } from 'payload'

import { payPalWritesAllowed } from '@/lib/trustred/courses/paypal'
import { hasRole, trustredRoles } from '@/access/hasRole'
import {
  assertCourseOrigin,
  assertCourseIntakeReady,
  assertNoCourseObligations,
} from '@/lib/trustred/courses/settings'

export const CourseSettings: GlobalConfig = {
  slug: 'course-settings',
  typescript: { interface: 'CourseSettings' },
  admin: { hidden: true },
  lockDocuments: false,
  graphQL: false,
  access: {
    read: hasRole(trustredRoles.settings),
    update: hasRole(trustredRoles.settings),
  },
  hooks: {
    beforeChange: [
      async ({ data, originalDoc, req }) => {
        if (req.payloadAPI === 'REST') assertCourseOrigin(req.headers)
        if (
          (data.paymentsEnabled ?? originalDoc?.paymentsEnabled) &&
          !payPalWritesAllowed(
            data.paymentEnvironment ?? originalDoc?.paymentEnvironment ?? 'sandbox',
          )
        ) {
          throw new APIError(
            'Live-Zahlungen sind gesperrt. Bitte Zahlungen deaktivieren oder die Sandbox für Tests wählen.',
            400,
          )
        }
        if ((data.mode === 'paused' || data.mode === 'open') && data.mode !== originalDoc?.mode) {
          const pages = await req.payload.count({
            collection: 'pages',
            req,
            overrideAccess: true,
            where: { slug: { equals: 'kurse' } },
          })
          if (pages.totalDocs)
            throw new APIError('Bitte zuerst die Seite mit dem Pfad /kurse umbenennen.', 400)
        }
        if (originalDoc?.mode === 'open' && data.mode === 'disabled') {
          throw new APIError('Bitte zuerst die Kursanmeldung pausieren.', 400)
        }
        if (originalDoc?.mode === 'paused' && data.mode === 'disabled') {
          await assertNoCourseObligations(req)
        }
        if (data.mode === 'open' && originalDoc?.mode !== 'open') {
          // A settings request must never establish its own proof of worker health.
          await assertCourseIntakeReady(req)
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'mode',
      type: 'select',
      required: true,
      defaultValue: 'disabled',
      options: [
        { label: 'Deaktiviert', value: 'disabled' },
        { label: 'Anmeldung pausiert', value: 'paused' },
        { label: 'Anmeldung geöffnet', value: 'open' },
      ],
    },
    { name: 'notificationEmail', type: 'email' },
    { name: 'paymentsEnabled', type: 'checkbox', defaultValue: false },
    {
      name: 'paymentEnvironment',
      type: 'select',
      required: true,
      defaultValue: 'sandbox',
      options: ['sandbox', 'live'],
    },
    {
      name: 'defaultCurrency',
      type: 'text',
      defaultValue: 'EUR',
      required: true,
      validate: (value: string | null | undefined) =>
        /^[A-Z]{3}$/.test(value ?? '') || 'Bitte einen dreistelligen Währungscode eingeben.',
    },
    {
      name: 'workerRuns',
      type: 'json',
      admin: { readOnly: true },
      access: { update: () => false },
    },
    ...[
      'workerHeartbeatAt',
      'workerDrainAt',
      'workerPaymentsAt',
      'workerNotificationsAt',
      'workerRemindersAt',
      'workerRetentionAt',
    ].map((name) => ({
      name,
      type: 'date' as const,
      admin: { readOnly: true },
      access: { update: () => false },
    })),
  ],
}
