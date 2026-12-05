'use client'

import { useEffect, useState } from 'react'

type Status = 'idle' | 'copied' | 'failed' | 'shared'

export function ShareActions({ title, url }: { title: string; url: string }) {
  const [status, setStatus] = useState<Status>('idle')
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'idle') {
      return
    }

    const timeout = window.setTimeout(() => setStatus('idle'), 2400)

    return () => window.clearTimeout(timeout)
  }, [status])

  function resolveUrl() {
    return url.startsWith('/') ? `${window.location.origin}${url}` : url
  }

  async function copyToClipboard(value: string) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(value)
        return true
      } catch {
        // Insecure contexts and denied permissions fall through to the legacy path.
      }
    }

    try {
      const textarea = document.createElement('textarea')
      textarea.value = value
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.opacity = '0'
      document.body.appendChild(textarea)
      textarea.select()
      const copied = document.execCommand('copy')
      document.body.removeChild(textarea)

      return copied
    } catch {
      return false
    }
  }

  async function copyLink() {
    const value = resolveUrl()
    const copied = await copyToClipboard(value)

    setFailedUrl(copied ? null : value)
    setStatus(copied ? 'copied' : 'failed')
  }

  async function shareNative() {
    if (!navigator.share) {
      await copyLink()
      return
    }

    try {
      await navigator.share({ title, url: resolveUrl() })
      setStatus('shared')
    } catch (error) {
      // Cancelling the share sheet is not an error; anything else falls back to copying.
      if (error instanceof Error && error.name === 'AbortError') {
        return
      }

      await copyLink()
    }
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-3">
        <button className="ff-btn-ghost" onClick={copyLink} type="button">
          {status === 'copied' ? 'Link kopiert' : 'Direktlink kopieren'}
        </button>
        <button className="ff-btn-ghost" onClick={shareNative} type="button">
          Teilen
        </button>
      </div>
      <p aria-live="polite" className="text-xs text-neutral-600">
        {status === 'failed' && failedUrl ? `Kopieren nicht möglich. Link: ${failedUrl}` : null}
        {status === 'shared' ? 'Geteilt.' : null}
      </p>
    </div>
  )
}
