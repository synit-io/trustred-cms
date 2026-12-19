import type { CollectionConfig } from 'payload'
import { hasRole, trustredRoles } from '@/access/hasRole'

const deny = () => false
export const FormDeliveries: CollectionConfig = {
  slug: 'form-deliveries',
  admin: { hidden: true },
  endpoints: false,
  graphQL: false,
  lockDocuments: false,
  access: { create: deny, read: hasRole(trustredRoles.settings), update: deny, delete: deny },
  fields: [
    { name: 'submission', type: 'number', required: true, index: true },
    { name: 'recipient', type: 'text', required: true },
    { name: 'message', type: 'json', access: { read: deny } },
    {
      name: 'status',
      type: 'select',
      required: true,
      options: ['queued', 'sending', 'delivered', 'failed', 'skipped', 'uncertain'],
    },
    { name: 'attempt', type: 'number', defaultValue: 0, required: true },
    { name: 'due', type: 'date', index: true },
    { name: 'audit', type: 'json' },
  ],
}
