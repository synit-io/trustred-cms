import type { SetupStep } from '@/lib/trustred/setup'

export function SetupProgress({ step }: { step: SetupStep }) {
  const items: Array<{ label: string; step: SetupStep }> = [
    { label: 'Admin', step: 'admin' },
    { label: 'Website', step: 'site' },
    { label: 'Kontakt', step: 'contact' },
    { label: 'Auftritt', step: 'appearance' },
    { label: 'Mail', step: 'mail' },
    { label: 'Fertig', step: 'done' },
  ]
  const currentIndex = items.findIndex((item) => item.step === step)

  return (
    <ol className="grid gap-2 sm:grid-cols-6">
      {items.map((item, index) => (
        <li
          className={`rounded-xl border px-3 py-2 text-sm font-semibold ${
            index === currentIndex
              ? 'border-brand-200 bg-brand-50 text-brand-700'
              : 'border-border-subtle bg-white text-neutral-500'
          }`}
          aria-current={index === currentIndex ? 'step' : undefined}
          key={item.step}
        >
          {index < currentIndex ? '✓ ' : index + 1 + '. '}
          {item.label}
          <span className="block text-xs">
            {index < currentIndex
              ? ' abgeschlossen'
              : index === currentIndex
                ? ' aktuell'
                : ' ausstehend'}
          </span>
        </li>
      ))}
    </ol>
  )
}
