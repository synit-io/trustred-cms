'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState, type ReactNode } from 'react'

export function IntakeForm({
  action,
  label,
  children,
  simulated = false,
}: {
  action: 'create' | 'confirm' | 'resend' | 'paypal'
  label: string
  children?: ReactNode
  simulated?: boolean
}) {
  const router = useRouter()
  // Two submit events can run before React commits the disabled button.
  const submitting = useRef(false)
  const feedback = useRef<HTMLParagraphElement>(null)
  const [message, setMessage] = useState('')
  const [pending, setPending] = useState(false)
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!pending && message) feedback.current?.focus()
  }, [message, pending])
  return (
    <form
      className="ff-card ff-form-grid min-w-0 grid-cols-1 [overflow-wrap:anywhere]"
      method="post"
      action={'/kurse/aktion/' + action}
      onSubmit={async (event) => {
        event.preventDefault()
        if (submitting.current || pending || done) return
        const checkout = action === 'paypal' && !simulated
        const form = event.currentTarget
        const data = new URLSearchParams()
        new FormData(form).forEach((value, key) => data.set(key, String(value)))
        // Fragments stay out of request URLs, referrers and access logs. Require
        // an explicit click so a mail preview cannot consume the confirmation.
        if (action === 'confirm') data.set('token', window.location.hash.slice(1))
        submitting.current = true
        setPending(true)
        try {
          const response = await fetch(form.action, {
            method: 'POST',
            body: data,
            redirect: 'error',
            headers: checkout ? { Accept: 'application/json' } : undefined,
          })
          if (response.status === 409 && response.headers.get('x-course-refresh') === '1') {
            // Refresh the server quote without replacing the participant's address fields.
            const consent = form.elements.namedItem('consentAccepted')
            if (consent instanceof HTMLInputElement) consent.checked = false
            router.refresh()
            setMessage(
              'Preis oder Datenschutzerklärung geändert. Bitte prüfe die aktualisierten Angaben und bestätige erneut.',
            )
            return
          }
          if (checkout && response.ok) {
            const { approval } = await response.json()
            const url = new URL(approval)
            if (
              !/^https:\/\/(www\.)?(sandbox\.)?paypal\.com$/.test(url.origin) ||
              url.username ||
              url.password
            )
              throw new Error()
            setDone(true)
            setMessage('Weiterleitung zu PayPal …')
            window.location.assign(url.href)
            return
          }
          setMessage(
            response.headers.get('content-type')?.startsWith('text/plain')
              ? await response.text()
              : 'Anfrage fehlgeschlagen.',
          )
          if (response.ok) {
            setDone(true)
            if (action === 'confirm') history.replaceState(history.state, '', location.pathname)
          }
        } catch {
          setMessage(
            checkout
              ? 'Zahlungsstatus unklar. Bitte kontaktiere den Veranstalter vor einer erneuten Zahlung.'
              : 'Verbindung fehlgeschlagen. Bitte versuche es später erneut.',
          )
        } finally {
          submitting.current = false
          setPending(false)
        }
      }}
    >
      {!done && (
        <>
          {children}
          {action === 'confirm' ? (
            <noscript>Für die Bestätigung ist JavaScript erforderlich.</noscript>
          ) : (
            <input hidden name="website" autoComplete="off" tabIndex={-1} />
          )}
          <button className="ff-btn-accent w-fit" type="submit" disabled={pending}>
            {pending ? 'Bitte warten …' : label}
          </button>
        </>
      )}
      <p ref={feedback} tabIndex={-1} role={message && !done ? 'alert' : 'status'}>
        {message}
      </p>
      {message && !done && action === 'confirm' && (
        <Link href="/kurse/bestaetigung-erneut-senden" className="underline">
          Bestätigungslink erneut anfordern
        </Link>
      )}
    </form>
  )
}
