'use client'

import Link from 'next/link'
import { useEffect } from 'react'

type Props = {
  error: Error & { digest?: string }
  reset: () => void
}

export default function FrontendError({ error, reset }: Props) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="site-container py-16">
      <article className="ff-card mx-auto max-w-3xl">
        <p className="ff-kicker">Fehler</p>
        <h1 className="text-[clamp(1.8rem,5vw,2.8rem)]">Das hat nicht funktioniert</h1>
        <p className="mt-4 text-neutral-700">
          Die Anfrage konnte nicht abgeschlossen werden. Bitte versuche es erneut. Wenn der Fehler
          bleibt, informiere uns über die Kontaktseite.
        </p>
        {error.digest ? (
          <p className="mt-3 text-xs text-neutral-500">Fehlercode: {error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="ff-btn-accent" onClick={reset} type="button">
            Erneut versuchen
          </button>
          <Link className="ff-btn-ghost" href="/">
            Zur Startseite
          </Link>
          <Link className="ff-btn-ghost" href="/kontakt">
            Kontakt
          </Link>
        </div>
      </article>
    </main>
  )
}
