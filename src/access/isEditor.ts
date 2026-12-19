import { hasRole, trustredRoles } from '@/access/hasRole'

export const isEditor = hasRole(trustredRoles.anyEditorial)
