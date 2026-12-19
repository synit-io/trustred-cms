'use client'

import { useEffect, useState } from 'react'
import { searchRelationships } from '@/lib/trustred/relationship-search'

type Option = { value: string; label: string }
export function RelationshipField({
  collection,
  label,
  value,
  onChange,
  options,
  name,
}: {
  collection: 'media' | 'forms' | 'equipment'
  label: string
  value: string
  onChange: (value: string) => void
  options: Option[]
  name?: string
}) {
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState<Awaited<ReturnType<typeof searchRelationships>>>()
  const [status, setStatus] = useState('')
  const needsLookup = Boolean(
    query || page !== 1 || (value && !options.some((item) => item.value === value)),
  )
  useEffect(() => {
    // Avoid a request for every mounted compartment until a search or missing selection.
    if (!needsLookup) return
    let active = true
    const timeout = setTimeout(async () => {
      setStatus('Suche läuft …')
      try {
        const next = await searchRelationships(collection, query, page, value)
        if (!active) return
        setResult(next)
        setStatus(next.total ? next.total + ' Treffer' : 'Keine Treffer. Bitte ändere die Suche.')
      } catch {
        if (active) setStatus('Suche fehlgeschlagen. Bitte erneut suchen.')
      }
    }, 300)
    return () => {
      active = false
      clearTimeout(timeout)
    }
  }, [query, page, collection, value, needsLookup])
  const items = needsLookup && result ? result.items : options.slice(1)
  return (
    <div className="grid gap-2">
      <label>
        {label} suchen
        <input
          className="ff-input"
          type="search"
          maxLength={120}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setPage(1)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') event.preventDefault()
          }}
        />
      </label>
      <div>
        <span role="status">{needsLookup ? status : null}</span>
        <button
          type="button"
          className="ff-btn-ghost"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          Zurück
        </button>
        <button
          type="button"
          className="ff-btn-ghost"
          disabled={needsLookup && result ? page >= result.pages : options.length <= 25}
          onClick={() => setPage(page + 1)}
        >
          Weiter
        </button>
      </div>
      <label>
        {label}
        <select
          className="ff-input"
          value={value}
          name={name}
          onChange={(event) => onChange(event.target.value)}
        >
          <option value="">{options[0]?.label}</option>
          {value && !items.some((item) => item.value === value) && (
            <option value={value}>#{value} · aktuelle Auswahl</option>
          )}
          {items.map((item) => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
