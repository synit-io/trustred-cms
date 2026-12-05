'use client'

import Link from 'next/link'
import { useEffect } from 'react'

type Props = {
  error: Error & { digest?: string }
  reset: () => void
}

export default function ManageError({ error, reset }: Props) {
  useEffect(() => {
    console.error(error)
  }, [error])

  return (
    <main className="site-container py-16">
      <article className="ff-card mx-auto max-w-3xl">
        <p className="ff-kicker">Verwaltung</p>
        <h1 className="text-[clamp(1.6rem,4vw,2.4rem)]">Die Aktion ist fehlgeschlagen</h1>
        <p className="mt-4 text-neutral-700">
          Der Vorgang wurde abgebrochen, es wurden keine Änderungen gespeichert. Bitte lade die
          Seite neu und versuche es erneut.
        </p>
        {error.digest ? (
          <p className="mt-3 text-xs text-neutral-500">Fehlercode: {error.digest}</p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <button className="ff-btn-accent" onClick={reset} type="button">
            Erneut versuchen
          </button>
          <Link className="ff-btn-ghost" href="/manage">
            Zur Übersicht
          </Link>
        </div>
      </article>
    </main>
  )
}
