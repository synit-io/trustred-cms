'use client'
import { useActionState, useEffect, useRef } from 'react'

type Failure = { error: string; name: string; email: string }
export function InitialAdminForm({ action }: { action: (form: FormData) => Promise<Failure> }) {
  const [state, submit, pending] = useActionState(
    (_: Failure | null, form: FormData) => action(form),
    null,
  )
  const error = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    error.current?.focus()
  }, [state])
  return (
    <form action={submit} className="ff-card grid gap-5">
      <div>
        <p className="ff-kicker">Schritt 1</p>
        <h2 className="text-3xl">Ersten Admin anlegen</h2>
      </div>
      {state && (
        <p role="alert" tabIndex={-1} ref={error}>
          {state.error}
        </p>
      )}
      <div className="ff-form-grid">
        <label>
          Name
          <input
            className="ff-input"
            defaultValue={state?.name}
            name="admin.displayName"
            required
          />
        </label>
        <label>
          E-Mail
          <input
            className="ff-input"
            defaultValue={state?.email}
            name="admin.email"
            required
            type="email"
          />
        </label>
        <label>
          Passwort
          <input
            className="ff-input"
            minLength={12}
            name="admin.password"
            required
            type="password"
          />
        </label>
        <label>
          Setup-Token
          <input
            autoComplete="off"
            className="ff-input"
            name="admin.setupToken"
            required
            type="password"
          />
        </label>
      </div>
      <button disabled={pending} className="ff-btn-accent w-fit" type="submit">
        Admin anlegen
      </button>
    </form>
  )
}
