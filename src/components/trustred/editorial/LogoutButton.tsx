'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export function LogoutButton() {
  const router = useRouter()
  const [isPending, setIsPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function onLogout() {
    setIsPending(true)
    setError(null)

    try {
      const response = await fetch('/manage/auth/logout', {
        credentials: 'include',
        method: 'POST',
      })

      if (!response.ok) {
        throw new Error(`Logout fehlgeschlagen (${response.status}).`)
      }

      router.replace('/manage/login')
      router.refresh()
    } catch (logoutError) {
      setError(
        logoutError instanceof Error
          ? logoutError.message
          : 'Logout fehlgeschlagen. Bitte lade die Seite neu.',
      )
      setIsPending(false)
    }
  }

  return (
    <div className="grid gap-2">
      <button className="ff-btn-ghost" disabled={isPending} onClick={onLogout} type="button">
        {isPending ? 'Abmelden …' : 'Logout'}
      </button>
      <p aria-live="polite" className="text-xs text-red-700">
        {error}
      </p>
    </div>
  )
}
