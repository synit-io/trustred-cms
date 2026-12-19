'use client'

import { unstable_rethrow } from 'next/navigation'
import { useEffect, useRef, useState, useTransition, type ReactNode } from 'react'

type Action = (data: FormData) => Promise<string | void>

export function useUnsavedChanges() {
  const dirtyRef = useRef(false)
  useEffect(() => {
    function warn(e: BeforeUnloadEvent) {
      if (dirtyRef.current) {
        e.preventDefault()
        e.returnValue = true
      }
    }
    // Client-side links can replace the editor without firing beforeunload.
    function follow(event: MouseEvent) {
      if (
        !dirtyRef.current ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return
      const link = event.target instanceof Element ? event.target.closest('a') : null
      if (
        !link ||
        link.target ||
        link.download ||
        link.origin !== location.origin ||
        (link.pathname === location.pathname && link.search === location.search)
      )
        return
      if (!window.confirm('Seite verlassen und ungespeicherte Eingaben verwerfen?')) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    window.addEventListener('beforeunload', warn)
    document.addEventListener('click', follow, true)
    return () => {
      window.removeEventListener('beforeunload', warn)
      document.removeEventListener('click', follow, true)
    }
  }, [])
  return dirtyRef
}

export function EditorForm({
  action,
  children,
  className,
  extraActions = {},
}: {
  action: Action
  children: ReactNode
  className: string
  extraActions?: Record<string, Action>
}) {
  const [pending, start] = useTransition()
  const [error, setError] = useState('')
  const dirtyRef = useUnsavedChanges()
  const notice = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) notice.current?.focus()
  }, [error, pending])
  // React resets uncontrolled inputs after a resolved form action, even for
  // validation errors. Submit a snapshot and keep the original controls mounted.
  return (
    <form
      method="post"
      className={className}
      aria-busy={pending}
      onChange={() => {
        dirtyRef.current = true
      }}
      onSubmit={(event) => {
        event.preventDefault()
        if (pending) return
        const submitter =
          event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null
        const data = new FormData(event.currentTarget, submitter)
        const handler = extraActions[submitter?.dataset.action ?? ''] ?? action
        setError('')
        start(async () => {
          try {
            const message = await handler(data)
            if (!message) {
              dirtyRef.current = false
              return
            }
            setError(message)
          } catch (error) {
            unstable_rethrow(error)
            setError('Der aktuelle Stand ist unklar. Bitte prüfe ihn vor einem erneuten Versuch.')
          }
        })
      }}
    >
      {pending && <p role="status">Bitte warten …</p>}
      <div ref={notice} tabIndex={-1} role="alert" hidden={!error} className="ff-card">
        {error}{' '}
        <a className="underline" target="_blank" rel="noopener" href="#">
          Aktuellen Stand vergleichen
        </a>
      </div>
      <fieldset disabled={pending} className="contents">
        {children}
      </fieldset>
    </form>
  )
}

export function DeleteRecord({ action, id, title }: { action: Action; id: number; title: string }) {
  const dialog = useRef<HTMLDialogElement>(null)
  return (
    <section className="ff-card">
      <button className="ff-btn-danger" type="button" onClick={() => dialog.current?.showModal()}>
        Eintrag löschen …
      </button>
      <dialog
        aria-label="Löschen bestätigen"
        ref={dialog}
        className="m-auto max-w-md rounded-xl p-6"
      >
        <EditorForm action={action} className="grid gap-4">
          <p>
            „{title}“ (#{id}) dauerhaft löschen? Verweise können ungültig werden. Auch
            ungespeicherte Eingaben gehen verloren.
          </p>
          <button type="button" className="ff-btn-ghost" onClick={() => dialog.current?.close()}>
            Abbrechen
          </button>
          <button type="submit" className="ff-btn-danger" name="confirmDelete" value={id}>
            Dauerhaft löschen
          </button>
        </EditorForm>
      </dialog>
    </section>
  )
}
