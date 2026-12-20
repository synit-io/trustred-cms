import Link from 'next/link'
import { isCourseDemo, isDisposableDemo } from '@/lib/trustred/courses/demo'
import React from 'react'
import { CookieConsentManager } from '@/components/trustred/CookieConsentManager'
import { getSiteSettings } from '@/lib/trustred/cms'
import { createPublicMetadata } from '@/lib/trustred/metadata'
import './styles.css'

export const dynamic = 'force-dynamic'

export async function generateMetadata() {
  const settings = await getSiteSettings()
  const metadata = createPublicMetadata(
    {
      title: settings.siteName,
      summary: settings.taglineSecondary || settings.taglinePrimary,
      meta: settings.meta,
    },
    settings.siteName,
  )
  return isDisposableDemo() ? { ...metadata, robots: { index: false, follow: false } } : metadata
}

export default async function RootLayout(props: { children: React.ReactNode }) {
  const { children } = props

  return (
    <html lang="de" data-scroll-behavior="smooth">
      <body>
        {isCourseDemo() && (
          <aside className="bg-amber-100 p-3 text-center text-neutral-900">
            Demo · Nur Testdaten und Adressen mit @example.test verwenden. Zahlungen und
            E-Mail-Bestätigung werden simuliert.{' '}
            {isDisposableDemo() ? (
              <>
                Alle Änderungen werden zur vollen Stunde gelöscht.{' '}
                <Link className="underline" href="/kurse">
                  Kurse ausprobieren
                </Link>{' '}
                ·{' '}
                <Link className="underline" href="/manage/login">
                  Demo-Zugang
                </Link>
              </>
            ) : (
              'Die Kursdaten werden regelmäßig zurückgesetzt.'
            )}
          </aside>
        )}
        <div>{children}</div>
        <CookieConsentManager />
      </body>
    </html>
  )
}
