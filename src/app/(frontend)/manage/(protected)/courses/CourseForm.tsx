'use client'

import { useUnsavedChanges } from '@/components/trustred/editorial/EditorForm'
import { useEffect, useRef, useActionState, startTransition, type ReactNode } from 'react'

export function CourseForm({
  action,
  label,
  children,
}: {
  action: (previous: string, form: FormData) => Promise<string>
  label: string
  children: ReactNode
}) {
  const [error, submit, pending] = useActionState(action, '')
  const notice = useRef<HTMLParagraphElement>(null)
  const dirtyRef = useUnsavedChanges()
  useEffect(() => {
    if (!pending && error) notice.current?.focus()
  }, [pending, error])
  return (
    <form
      action={submit}
      aria-busy={pending}
      onChange={() => {
        dirtyRef.current = true
      }}
      className="ff-form-grid"
      onSubmit={(event) => {
        // Keep entered values when server validation fails.
        event.preventDefault()
        if (pending) return
        const form = new FormData(event.currentTarget)
        startTransition(() => submit(form))
      }}
    >
      <fieldset className="contents" disabled={pending}>
        {children}
      </fieldset>
      {pending && <p role="status">Bitte warten …</p>}
      {!pending && error && (
        <p tabIndex={-1} ref={notice} role="alert">
          {error}
        </p>
      )}
      <button className="ff-btn-accent w-fit" type="submit" disabled={pending}>
        {label}
      </button>
    </form>
  )
}
