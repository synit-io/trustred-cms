'use client'
import { useState, type CSSProperties } from 'react'
import { safeTheme, validThemeColor } from '@/lib/trustred/theme'

export function ThemePreview({ initial }: { initial: Record<string, string> }) {
  const [values, setValues] = useState(initial)
  return (
    <>
      {Object.entries(values).map(([field, value]) => (
        <label key={field}>
          {field === 'surfaceColor'
            ? 'Hintergrund'
            : field === 'brandColor'
              ? 'Markenfarbe'
              : 'Markenfarbe bei Fokus und Hover'}
          <input
            className="ff-input"
            name={'theme.' + field}
            value={value}
            onChange={(event) => setValues({ ...values, [field]: event.target.value })}
          />
          {value && !validThemeColor(value, field === 'surfaceColor') && (
            <span role="alert">
              Bitte #RRGGBB und{' '}
              {field === 'surfaceColor'
                ? 'einen helleren Hintergrund'
                : 'eine dunklere Markenfarbe'}{' '}
              wählen. Vorschau zeigt Ersatzfarbe.
            </span>
          )}
        </label>
      ))}
      <div
        style={{ ...safeTheme(values), background: 'var(--surface-page)' } as CSSProperties}
        className="flex flex-wrap gap-3 p-4"
      >
        <button type="button" className="ff-btn-accent">
          Vorschau
        </button>
        <button type="button" className="ff-btn-accent" disabled>
          Deaktiviert
        </button>
      </div>
    </>
  )
}
