// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  isValidEmailAddress,
  isValidSenderAddress,
  parseEmailAddressList,
} from '@/lib/trustred/email-address'
import { safeFormRedirectPath } from '@/lib/trustred/form-redirect'
import { formatManageDateTime } from '@/lib/trustred/manage-format'
import { getBlockValidationIssues } from '@/lib/trustred/page-block-validation'
import { normalizePublicPath } from '@/lib/trustred/slugify'
import type { PageLayoutBlock } from '@/lib/trustred/page-builder'

describe('review fixes', () => {
  it('keeps form redirects on local paths', () => {
    expect(safeFormRedirectPath('/danke')).toBe('/danke')
    expect(safeFormRedirectPath('/..//evil.example')).toBeNull()
    expect(safeFormRedirectPath('/danke\r\nLocation: https://evil.example')).toBeNull()
    expect(safeFormRedirectPath('javascript:alert(1)')).toBeNull()
    expect(safeFormRedirectPath('/\\\\evil.example')).toBeNull()
  })

  it('validates notification recipients before they are stored', () => {
    expect(isValidEmailAddress('info@example.org')).toBe(true)
    expect(isValidEmailAddress('"Wehr" <info@example.org>')).toBe(true)
    expect(isValidEmailAddress('info@example')).toBe(false)
    expect(isValidSenderAddress('"Wehr" <info@example.org>')).toBe(true)

    expect(parseEmailAddressList('a@example.org, b@example.org')).toEqual({
      addresses: ['a@example.org', 'b@example.org'],
      invalid: [],
    })
    expect(parseEmailAddressList('a@example.org, kaputt')).toEqual({
      addresses: ['a@example.org'],
      invalid: ['kaputt'],
    })
  })

  it('does not crash on draft blocks that miss required fields', () => {
    const draftBlocks: PageLayoutBlock[] = [
      { blockType: 'hero' },
      { blockType: 'banner' },
      { blockType: 'feed' },
      { blockType: 'html' },
      { blockType: 'form', formMode: 'custom' },
    ] as unknown as PageLayoutBlock[]

    for (const block of draftBlocks) {
      expect(() => getBlockValidationIssues(block, [])).not.toThrow()
    }
  })

  it('formats invalid management timestamps without throwing', () => {
    expect(formatManageDateTime(undefined)).toBe('Unbekannt')
    expect(formatManageDateTime('keine-zeit')).toBe('keine-zeit')
  })

  it('normalises request paths before page lookup', () => {
    expect(normalizePublicPath('/Termine//Archiv/')).toBe('/termine/archiv')
    expect(normalizePublicPath('/')).toBe('/')
  })
})
