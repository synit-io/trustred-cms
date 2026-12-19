'use client'

import Link from 'next/link'
import { useState, useEffect, useRef } from 'react'

type LoginResponse = {
  redirectTo?: string
}

export function LoginForm({ demo = false }: { demo?: boolean }) {
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const notice = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (error) notice.current?.focus()
  }, [error])

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    setLoading(true)
    setError(null)

    const form = event.currentTarget
    const formData = new FormData(form)
    try {
      const response = await fetch('/manage/auth/login', {
        body: JSON.stringify({
          email: formData.get('email'),
          password: formData.get('password'),
        }),
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        method: 'POST',
      })

      if (!response.ok) {
        const retry = Number(response.headers.get('Retry-After'))
        if (response.status === 429) {
          setError(
            retry > 0
              ? `Zu viele Anmeldeversuche. Bitte in ${retry <= 60 ? '1 Minute' : Math.ceil(retry / 60) + ' Minuten'} erneut versuchen.`
              : 'Zu viele Anmeldeversuche. Bitte später erneut versuchen.',
          )
        } else if (response.status === 403)
          setError('Kein Zugriff. Bitte die Administration kontaktieren.')
        else if (response.status >= 500)
          setError('Anmeldung derzeit nicht möglich. Bitte später erneut versuchen.')
        else setError('Login fehlgeschlagen. Bitte Zugangsdaten prüfen.')
        return
      }

      const result = (await response.json()) as LoginResponse
      window.location.assign(result.redirectTo ?? '/manage')
    } catch {
      setError('Anmeldung derzeit nicht möglich. Bitte versuche es erneut.')
    } finally {
      const password = form.elements.namedItem('password')
      if (password instanceof HTMLInputElement) password.value = ''
      setLoading(false)
    }
  }

  return (
    <form
      aria-busy={loading}
      method="post"
      action="/manage/auth/login"
      className="ff-form-grid"
      onSubmit={onSubmit}
    >
      <label>
        E-Mail
        <input
          className="ff-input"
          name="email"
          autoComplete="username"
          defaultValue={demo ? 'demo@example.test' : undefined}
          required
          type="email"
        />
      </label>
      <label>
        Passwort
        <input
          className="ff-input"
          disabled={loading}
          name="password"
          autoComplete="current-password"
          required
          type="password"
        />
      </label>
      {error ? (
        <p
          ref={notice}
          tabIndex={-1}
          role="alert"
          className="text-sm font-semibold text-status-danger-fg"
        >
          {error}
        </p>
      ) : null}
      <button className="ff-btn-accent w-fit" disabled={loading} type="submit">
        {loading ? 'Anmeldung...' : 'Anmelden'}
      </button>
      <Link className="underline" href="/admin/forgot">
        Passwort vergessen?
      </Link>
    </form>
  )
}
