'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useSyncExternalStore } from 'react'

function subscribe(notify: () => void) {
  window.addEventListener('hashchange', notify)
  window.addEventListener('popstate', notify)
  return () => {
    window.removeEventListener('hashchange', notify)
    window.removeEventListener('popstate', notify)
  }
}
export function CourseNavLink({ href, children }: { href: string; children: string }) {
  const path = usePathname()
  const hash = useSyncExternalStore(
    subscribe,
    () => location.hash,
    () => '',
  )
  const root = '/manage/courses'
  const current =
    path === root
      ? root + (['#kurse', '#einstellungen'].includes(hash) ? hash : '')
      : /^\/manage\/courses\/(new|[0-9]+)/.test(path)
        ? root + '#kurse'
        : path.split('/').slice(0, 4).join('/')
  const active = current === href
  return (
    <Link
      href={href}
      onClick={() => {
        if (href.startsWith(root + '#') || href === root)
          requestAnimationFrame(() => window.dispatchEvent(new Event('hashchange')))
      }}
      aria-current={active ? 'page' : undefined}
      className={active ? 'rounded bg-brand-100 px-2 font-bold text-brand-900' : undefined}
    >
      {children}
    </Link>
  )
}
