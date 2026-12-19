'use client'
import { useEffect, useState } from 'react'
import { previewFormCopy } from '@/lib/trustred/form-preview'

export function FormCopyPreview({
  source,
  intro,
  success,
}: {
  source: number | 'join' | 'contact' | null
  intro?: string | null
  success?: string | null
}) {
  const [copy, setCopy] = useState<Awaited<ReturnType<typeof previewFormCopy>>>()
  useEffect(() => {
    let active = true
    if (source)
      void previewFormCopy(source)
        .then((result) => {
          if (active) setCopy(result)
        })
        .catch(() => {
          if (active) setCopy(null)
        })
    return () => {
      active = false
    }
  }, [source])
  if (!source || copy === null) return <p>Formularvorschau nicht verfügbar.</p>
  if (!copy) return <p>Formular wird geladen …</p>
  return (
    <>
      <p className="mt-2 text-sm text-neutral-700">{copy.title}</p>
      <p className="mt-3 text-sm leading-7 text-neutral-600">{intro?.trim() || copy.description}</p>
      <p className="mt-3 text-sm text-neutral-700">
        {copy.redirect ? 'Weiterleitung nach dem Absenden' : success?.trim() || copy.successMessage}
      </p>
    </>
  )
}
