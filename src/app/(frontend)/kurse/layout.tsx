import type { ReactNode } from 'react'
import { SiteShell } from '@/components/trustred/SiteShell'
import { getSiteSettings } from '@/lib/trustred/cms'

export const metadata = {
  robots: { index: false, follow: false },
  referrer: 'same-origin' as const,
}

export default async function RegistrationLayout({ children }: { children: ReactNode }) {
  return (
    <SiteShell pathname="/kurse" settings={await getSiteSettings()}>
      <section className="ff-section">
        <div className="site-container grid gap-6">{children}</div>
      </section>
    </SiteShell>
  )
}
